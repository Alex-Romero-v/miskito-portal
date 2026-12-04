import { get, set } from "idb-keyval";

export interface QueuedRecording {
  client_uuid: string;
  token: string;
  contributor_id: string;
  prompt_id: string | null;
  source_type: "guided" | "community_submission";
  text_es: string;
  text_mi: string;
  blob: Blob;
  mime: string;
  bytes: number;
  ms: number;
  created_at: number;
  attempts: number;
  last_error: string | null;
  next_retry_at: number;
}

export interface SentRecordSummary {
  client_uuid: string;
  prompt_id: string | null;
  text_mi: string;
  sent_at: number;
}

const QUEUE_KEY = "vm_offline_queue_v1";
const SENT_KEY = "vm_sent_history_v1";
const BACKOFF_MS = [2_000, 5_000, 15_000, 45_000, 120_000, 300_000];

export function computeNextRetryDelay(attempts: number): number {
  const idx = Math.min(Math.max(0, attempts - 1), BACKOFF_MS.length - 1);
  return BACKOFF_MS[idx] ?? 300_000;
}

export async function getQueue(): Promise<QueuedRecording[]> {
  const list = await get<QueuedRecording[]>(QUEUE_KEY);
  return Array.isArray(list) ? list : [];
}

export async function getSentHistory(): Promise<SentRecordSummary[]> {
  const list = await get<SentRecordSummary[]>(SENT_KEY);
  return Array.isArray(list) ? list : [];
}

export async function enqueueRecording(
  item: Omit<QueuedRecording, "attempts" | "last_error" | "next_retry_at">
): Promise<QueuedRecording[]> {
  const current = await getQueue();
  // Idempotencia por client_uuid
  if (current.some((r) => r.client_uuid === item.client_uuid)) {
    return current;
  }
  const next: QueuedRecording[] = [
    ...current,
    {
      ...item,
      attempts: 0,
      last_error: null,
      next_retry_at: 0,
    },
  ];
  await set(QUEUE_KEY, next);
  return next;
}

export async function markRecordingAttemptFailed(
  clientUuid: string,
  errorMessage: string,
  now = Date.now()
): Promise<QueuedRecording[]> {
  const current = await getQueue();
  const next = current.map((item) => {
    if (item.client_uuid !== clientUuid) return item;
    const attempts = item.attempts + 1;
    return {
      ...item,
      attempts,
      last_error: errorMessage,
      next_retry_at: now + computeNextRetryDelay(attempts),
    };
  });
  await set(QUEUE_KEY, next);
  return next;
}

export async function removeRecordingAfterConfirm(
  clientUuid: string
): Promise<{ queue: QueuedRecording[]; sent: SentRecordSummary[] }> {
  const current = await getQueue();
  const removed = current.find((item) => item.client_uuid === clientUuid);
  const queue = current.filter((item) => item.client_uuid !== clientUuid);
  await set(QUEUE_KEY, queue);

  const sent = await getSentHistory();
  if (removed && !sent.some((s) => s.client_uuid === clientUuid)) {
    const nextSent: SentRecordSummary[] = [
      {
        client_uuid: removed.client_uuid,
        prompt_id: removed.prompt_id,
        text_mi: removed.text_mi,
        sent_at: Date.now(),
      },
      ...sent,
    ].slice(0, 200);
    await set(SENT_KEY, nextSent);
    return { queue, sent: nextSent };
  }
  return { queue, sent };
}

export async function resetRetryTimers(): Promise<QueuedRecording[]> {
  const current = await getQueue();
  const next = current.map((item) => ({ ...item, next_retry_at: 0 }));
  await set(QUEUE_KEY, next);
  return next;
}

export interface UploadDeps {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function uploadSingleRecording(
  item: QueuedRecording,
  deps: UploadDeps = {}
): Promise<void> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 60_000;

  // 1. Pedir Presigned PUT URL
  const urlRes = await fetchFn("/api/contribute/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: item.token,
      contributor_id: item.contributor_id,
      client_uuid: item.client_uuid,
      mime: item.mime,
      bytes: item.bytes,
      ms: item.ms,
    }),
  });
  if (!urlRes.ok) {
    throw new Error(`upload_url_${urlRes.status}`);
  }
  const { upload_url, key } = (await urlRes.json()) as {
    upload_url: string;
    key: string;
  };

  // 2. PUT directo a R2 con AbortController (máx 60 s)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const putRes = await fetchFn(upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": item.mime,
      },
      body: item.blob,
      signal: controller.signal,
    });
    if (!putRes.ok) {
      throw new Error(`r2_put_${putRes.status}`);
    }
  } finally {
    clearTimeout(timer);
  }

  // 3. Confirmar en servidor (idempotente por client_uuid)
  const confirmRes = await fetchFn("/api/contribute/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: item.token,
      contributor_id: item.contributor_id,
      client_uuid: item.client_uuid,
      prompt_id: item.prompt_id,
      source_type: item.source_type,
      text_es: item.text_es,
      text_mi: item.text_mi,
      raw_mi_key: key,
      mime: item.mime,
      bytes: item.bytes,
      ms: item.ms,
    }),
  });
  if (!confirmRes.ok) {
    throw new Error(`confirm_${confirmRes.status}`);
  }
}

export async function processQueueSerial(
  opts: { force?: boolean; onProgress?: (pending: number) => void; deps?: UploadDeps } = {}
): Promise<{ sentCount: number; failedCount: number; remaining: number }> {
  if (opts.force) {
    await resetRetryTimers();
  }
  const queue = await getQueue();
  const now = Date.now();
  let sentCount = 0;
  let failedCount = 0;

  for (const item of queue) {
    if (!opts.force && item.next_retry_at > now) {
      continue;
    }
    try {
      await uploadSingleRecording(item, opts.deps);
      const { queue: updated } = await removeRecordingAfterConfirm(item.client_uuid);
      sentCount++;
      opts.onProgress?.(updated.length);
    } catch (err) {
      failedCount++;
      const msg = err instanceof Error ? err.message : "upload_error";
      await markRecordingAttemptFailed(item.client_uuid, msg);
    }
  }

  const finalQueue = await getQueue();
  return { sentCount, failedCount, remaining: finalQueue.length };
}
