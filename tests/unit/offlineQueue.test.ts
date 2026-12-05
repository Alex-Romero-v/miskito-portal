import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  computeNextRetryDelay,
  enqueueRecording,
  getQueue,
  getQueuedBlob,
  getSentHistory,
  markRecordingAttemptFailed,
  processQueueSerial,
  removeRecordingAfterConfirm,
} from "@/lib/offlineQueue";

describe("offlineQueue", () => {
  it("encola de forma idempotente, calcula SHA-256, guarda blob separado y limpia al confirmar", async () => {
    const uuid = "33333333-3333-4333-8333-333333333333";
    const blob = new Blob(["audio-bytes-miskito"], { type: "audio/webm" });

    await enqueueRecording({
      client_uuid: uuid,
      token: "tkn_TEST12345678",
      contributor_id: "11111111-1111-4111-8111-111111111111",
      prompt_id: "ej_001",
      source_type: "guided",
      text_es: "Buenos días",
      text_mi: "Naksa",
      blob,
      mime: "audio/webm",
      bytes: blob.size,
      ms: 2500,
      created_at: Date.now(),
    });

    // Re-encolar mismo client_uuid no duplica
    await enqueueRecording({
      client_uuid: uuid,
      token: "tkn_TEST12345678",
      contributor_id: "11111111-1111-4111-8111-111111111111",
      prompt_id: "ej_001",
      source_type: "guided",
      text_es: "Buenos días",
      text_mi: "Naksa",
      blob,
      mime: "audio/webm",
      bytes: blob.size,
      ms: 2500,
      created_at: Date.now(),
    });

    let q = await getQueue();
    expect(q.length).toBe(1);
    expect(q[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    const storedBlob = await getQueuedBlob(uuid);
    expect(storedBlob).toBeDefined();

    // v5: retroceso con fluctuación; con random()=1 se usa el retardo base completo
    await markRecordingAttemptFailed(uuid, "network_error", 1000, () => 1);
    q = await getQueue();
    expect(q[0]?.attempts).toBe(1);
    expect(q[0]?.next_retry_at).toBe(1000 + computeNextRetryDelay(1));
    expect(q[0]?.needs_attention).toBe(false);

    await removeRecordingAfterConfirm(uuid);
    q = await getQueue();
    expect(q.length).toBe(0);
    expect(await getQueuedBlob(uuid)).toBeUndefined();

    const sent = await getSentHistory();
    expect(sent.some((s) => s.client_uuid === uuid)).toBe(true);
  });

  it("sincroniza offline -> online enviando SHA-256 y reintentando tras fallo de red", async () => {
    const uuid = "44444444-4444-4444-8444-444444444444";
    const blob = new Blob(["audio-offline-online"], { type: "audio/webm" });

    await enqueueRecording({
      client_uuid: uuid,
      token: "tkn_TEST12345678",
      contributor_id: "11111111-1111-4111-8111-111111111111",
      prompt_id: "ej_002",
      source_type: "guided",
      text_es: "Gracias",
      text_mi: "Tingki",
      blob,
      mime: "audio/webm",
      bytes: blob.size,
      ms: 1800,
      created_at: Date.now(),
    });

    // Intento 1: simula corte de red
    const failFetch: typeof fetch = async () => {
      throw new Error("offline");
    };
    const resFail = await processQueueSerial({ force: true, deps: { fetchFn: failFetch } });
    expect(resFail.sentCount).toBe(0);
    expect(resFail.failedCount).toBe(1);
    expect(resFail.remaining).toBe(1);

    // Intento 2: vuelve la señal y el servidor confirma con SHA-256
    let confirmPayload: Record<string, unknown> | null = null;
    const okFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/contribute/upload-url")) {
        return new Response(
          JSON.stringify({
            already_confirmed: false,
            upload_url: "https://mock.r2.cloudflarestorage.com/bucket/raw_mi/2026/12/test.webm",
            key: `raw_mi/2026/12/${uuid}.webm`,
            provider: "r2",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("r2.cloudflarestorage.com")) {
        return new Response(null, { status: 200 });
      }
      if (url.endsWith("/api/contribute/confirm")) {
        confirmPayload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ id: "rec-1", duplicate: false, status: "verified" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    };

    const resOk = await processQueueSerial({ force: true, deps: { fetchFn: okFetch } });
    expect(resOk.sentCount).toBe(1);
    expect(resOk.remaining).toBe(0);
    expect(confirmPayload).not.toBeNull();
    expect((confirmPayload as Record<string, unknown> | null)?.sha256).toMatch(
      /^[0-9a-f]{64}$/
    );
  });
});
