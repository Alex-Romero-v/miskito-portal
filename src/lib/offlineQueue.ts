import { del, get, set } from "idb-keyval";
import type { DeviceInfo } from "./schema";
import { sha256Hex } from "./sha256";

export interface QueuedRecordingMeta {
  client_uuid: string;
  token: string;
  contributor_id: string;
  prompt_id: string | null;
  source_type: "guided" | "community_submission";
  text_es: string;
  text_mi: string;
  mime: string;
  bytes: number;
  ms: number;
  sha256: string;
  device_info?: DeviceInfo;
  created_at: number;
  attempts: number;
  last_error: string | null;
  next_retry_at: number;
}

export interface QueuedRecording extends QueuedRecordingMeta {
  blob?: Blob;
}

export interface SentRecordSummary {
  client_uuid: string;
  prompt_id: string | null;
  text_mi: string;
  sent_at: number;
}

export class StorageQuotaError extends Error {
  constructor(message = "Espacio insuficiente en el teléfono") {
    super(message);
    this.name = "StorageQuotaError";
  }
}

const LEGACY_QUEUE_KEY = "vm_offline_queue_v1";
const META_QUEUE_KEY = "vm_offline_meta_v2";
const BLOB_KEY_PREFIX = "vm_offline_blob_";
const SENT_KEY = "vm_sent_history_v1";
const BACKOFF_MS = [2_000, 5_000, 15_000, 45_000, 120_000, 300_000];

// Serializa mutaciones sobre META_QUEUE_KEY para evitar pérdida de elementos
// si el usuario guarda una grabación mientras la sincronización actualiza la cola.
let queueMutationTail: Promise<unknown> = Promise.resolve();
function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queueMutationTail.then(fn, fn);
  queueMutationTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// Evita dos ejecuciones concurrentes de processQueueSerial (p. ej. evento online + botón manual)
let activeSyncPromise: Promise<{
  sentCount: number;
  failedCount: number;
  remaining: number;
}> | null = null;

export function computeNextRetryDelay(attempts: number): number {
  const idx = Math.min(Math.max(0, attempts - 1), BACKOFF_MS.length - 1);
  return BACKOFF_MS[idx] ?? 300_000;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name ?? "";
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function migrateLegacyQueueIfNeeded(): Promise<void> {
  const legacy = await get<Array<QueuedRecording & { blob: Blob }>>(LEGACY_QUEUE_KEY);
  if (!Array.isArray(legacy) || legacy.length === 0) return;

  const existingMeta = (await get<QueuedRecordingMeta[]>(META_QUEUE_KEY)) ?? [];
  const nextMeta = [...existingMeta];

  for (const item of legacy) {
    if (nextMeta.some((m) => m.client_uuid === item.client_uuid)) continue;
    const sha256 = item.sha256 || (item.blob ? await sha256Hex(item.blob) : "");
    if (item.blob) {
      await set(BLOB_KEY_PREFIX + item.client_uuid, item.blob);
    }
    const { blob: _ignored, ...rest } = item;
    void _ignored;
    nextMeta.push({ ...rest, sha256 });
  }

  await set(META_QUEUE_KEY, nextMeta);
  await del(LEGACY_QUEUE_KEY);
}

export async function getQueue(): Promise<QueuedRecordingMeta[]> {
  await migrateLegacyQueueIfNeeded();
  const list = await get<QueuedRecordingMeta[]>(META_QUEUE_KEY);
  return Array.isArray(list) ? list : [];
}

export async function getQueuedBlob(clientUuid: string): Promise<Blob | undefined> {
  return get<Blob>(BLOB_KEY_PREFIX + clientUuid);
}

export async function getSentHistory(): Promise<SentRecordSummary[]> {
  const list = await get<SentRecordSummary[]>(SENT_KEY);
  return Array.isArray(list) ? list : [];
}

export async function enqueueRecording(
  item: Omit<QueuedRecordingMeta, "attempts" | "last_error" | "next_retry_at" | "sha256"> & {
    blob: Blob;
    sha256?: string;
  }
): Promise<QueuedRecordingMeta[]> {
  const sha256 = item.sha256 ?? (await sha256Hex(item.blob));
  const { blob, ...metaFields } = item;

  return withQueueLock(async () => {
    const current = await getQueue();
    // Idempotencia por client_uuid
    if (current.some((r) => r.client_uuid === item.client_uuid)) {
      return current;
    }

    const entry: QueuedRecordingMeta = {
      ...metaFields,
      sha256,
      attempts: 0,
      last_error: null,
      next_retry_at: 0,
    };

    try {
      // Guardar el audio en una clave individual para evitar cargar todos los Blobs en RAM (Android Go)
      await set(BLOB_KEY_PREFIX + item.client_uuid, blob);
      const next = [...current, entry];
      await set(META_QUEUE_KEY, next);
      return next;
    } catch (err) {
      // Limpieza si falló al guardar metadatos
      await del(BLOB_KEY_PREFIX + item.client_uuid).catch(() => {});
      if (isQuotaError(err)) {
        throw new StorageQuotaError();
      }
      throw err;
    }
  });
}

export async function markRecordingAttemptFailed(
  clientUuid: string,
  errorMessage: string,
  now = Date.now()
): Promise<QueuedRecordingMeta[]> {
  return withQueueLock(async () => {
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
    await set(META_QUEUE_KEY, next);
    return next;
  });
}

export async function removeRecordingAfterConfirm(
  clientUuid: string
): Promise<{ queue: QueuedRecordingMeta[]; sent: SentRecordSummary[] }> {
  return withQueueLock(async () => {
    const current = await getQueue();
    const removed = current.find((item) => item.client_uuid === clientUuid);
    const queue = current.filter((item) => item.client_uuid !== clientUuid);
    await set(META_QUEUE_KEY, queue);
    await del(BLOB_KEY_PREFIX + clientUuid).catch(() => {});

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
  });
}

export async function resetRetryTimers(): Promise<QueuedRecordingMeta[]> {
  return withQueueLock(async () => {
    const current = await getQueue();
    const next = current.map((item) => ({ ...item, next_retry_at: 0 }));
    await set(META_QUEUE_KEY, next);
    return next;
  });
}

export interface UploadDeps {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function uploadSingleRecording(
  item: QueuedRecordingMeta,
  deps: UploadDeps = {}
): Promise<void> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 60_000;
  const apiTimeoutMs = Math.min(timeoutMs, 25_000);

  const blob = await getQueuedBlob(item.client_uuid);
  if (!blob) {
    throw new Error("missing_local_blob");
  }

  const sha256 = item.sha256 || (await sha256Hex(blob));

  // 1. Pedir URL de subida (crea/actualiza registro en estado 'uploading' de forma idempotente)
  const urlRes = await fetchWithTimeout(
    fetchFn,
    "/api/contribute/upload-url",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: item.token,
        contributor_id: item.contributor_id,
        client_uuid: item.client_uuid,
        mime: item.mime,
        bytes: item.bytes,
        ms: item.ms,
        sha256,
        prompt_id: item.prompt_id,
        source_type: item.source_type,
        text_es: item.text_es,
        text_mi: item.text_mi,
        device_info: item.device_info,
        recorded_at: new Date(item.created_at).toISOString(),
      }),
    },
    apiTimeoutMs
  );
  if (!urlRes.ok) {
    throw new Error(`upload_url_${urlRes.status}`);
  }
  const urlData = (await urlRes.json()) as {
    already_confirmed?: boolean;
    upload_url?: string;
    key?: string;
    provider?: string;
  };

  if (urlData.already_confirmed) {
    return;
  }

  if (!urlData.upload_url || !urlData.key) {
    throw new Error("upload_url_invalid_payload");
  }

  // 2. PUT directo a R2 o al endpoint firmado de Vercel Blob con AbortController (máx 60 s)
  let uploadedBlobUrl: string | null = null;
  const putRes = await fetchWithTimeout(
    fetchFn,
    urlData.upload_url,
    {
      method: "PUT",
      headers: {
        "Content-Type": item.mime,
      },
      body: blob,
    },
    timeoutMs
  );
  if (!putRes.ok) {
    throw new Error(`storage_put_${putRes.status}`);
  }
  if (urlData.provider === "vercel_blob") {
    try {
      const putJson = (await putRes.json()) as { url?: string };
      if (putJson.url) uploadedBlobUrl = putJson.url;
    } catch {
      // Ignorar si no devuelve JSON
    }
  }

  // 3. Confirmar en servidor (idempotente por client_uuid + verificación tamaño y SHA-256)
  const confirmRes = await fetchWithTimeout(
    fetchFn,
    "/api/contribute/confirm",
    {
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
        raw_mi_key: urlData.key,
        ...(uploadedBlobUrl ? { raw_mi_url: uploadedBlobUrl } : {}),
        mime: item.mime,
        bytes: item.bytes,
        ms: item.ms,
        sha256,
        device_info: item.device_info,
        recorded_at: new Date(item.created_at).toISOString(),
      }),
    },
    apiTimeoutMs
  );
  if (!confirmRes.ok) {
    throw new Error(`confirm_${confirmRes.status}`);
  }
}

export async function processQueueSerial(
  opts: {
    force?: boolean;
    onProgress?: (pending: number) => void;
    deps?: UploadDeps;
  } = {}
): Promise<{ sentCount: number; failedCount: number; remaining: number }> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const run = (async () => {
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
        const { queue: updated } = await removeRecordingAfterConfirm(
          item.client_uuid
        );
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
  })();

  activeSyncPromise = run;
  try {
    return await run;
  } finally {
    if (activeSyncPromise === run) {
      activeSyncPromise = null;
    }
  }
}
