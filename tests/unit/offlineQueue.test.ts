import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  computeNextRetryDelay,
  enqueueRecording,
  getQueue,
  getSentHistory,
  markRecordingAttemptFailed,
  removeRecordingAfterConfirm,
} from "@/lib/offlineQueue";

describe("offlineQueue", () => {
  it("encola de forma idempotente, registra reintentos y borra solo tras confirmar", async () => {
    const uuid = "33333333-3333-4333-8333-333333333333";
    const blob = new Blob(["audio-bytes"], { type: "audio/webm" });

    await enqueueRecording({
      client_uuid: uuid,
      token: "tkn_TEST12345678",
      contributor_id: "11111111-1111-4111-8111-111111111111",
      prompt_id: "ej_001",
      source_type: "guided",
      text_es: "EJEMPLO",
      text_mi: "EJEMPLO",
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
      text_es: "EJEMPLO",
      text_mi: "EJEMPLO",
      blob,
      mime: "audio/webm",
      bytes: blob.size,
      ms: 2500,
      created_at: Date.now(),
    });

    let q = await getQueue();
    expect(q.length).toBe(1);

    await markRecordingAttemptFailed(uuid, "network_error", 1000);
    q = await getQueue();
    expect(q[0]?.attempts).toBe(1);
    expect(q[0]?.next_retry_at).toBe(1000 + computeNextRetryDelay(1));

    await removeRecordingAfterConfirm(uuid);
    q = await getQueue();
    expect(q.length).toBe(0);

    const sent = await getSentHistory();
    expect(sent.some((s) => s.client_uuid === uuid)).toBe(true);
  });
});
