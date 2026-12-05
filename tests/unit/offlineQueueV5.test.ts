import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clear } from "idb-keyval";
import {
  StorageQuotaError,
  computeNextRetryDelay,
  computeRetryDelayWithJitter,
  enqueueRecording,
  getQueue,
  getQueuedBlob,
  hasRoomFor,
  isPermanentUploadError,
  markRecordingAttemptFailed,
  msUntilNextRetry,
  processQueueSerial,
} from "@/lib/offlineQueue";

const base = {
  token: "tkn_TEST12345678",
  contributor_id: "11111111-1111-4111-8111-111111111111",
  prompt_id: "ej_009",
  source_type: "guided" as const,
  text_es: "Agua",
  text_mi: "Li",
  mime: "audio/webm",
  ms: 2000,
  created_at: 0,
};

function item(uuid: string, content = "audio") {
  const blob = new Blob([content], { type: "audio/webm" });
  return { ...base, client_uuid: uuid, blob, bytes: blob.size };
}

/** Servidor simulado: cuenta llamadas y permite cortar en cualquier paso. */
function server(opts: { failAt?: "upload-url" | "put" | "confirm" | null; putStatus?: number } = {}) {
  const calls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/contribute/upload-url")) {
      calls.push("upload-url");
      if (opts.failAt === "upload-url") throw new Error("offline");
      return new Response(
        JSON.stringify({ upload_url: "/api/contribute/upload-blob?x=1", key: "raw_mi/k.webm", provider: "vercel_blob" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("/api/contribute/upload-blob")) {
      calls.push("put");
      if (opts.failAt === "put") throw new Error("offline");
      return new Response(JSON.stringify({ url: "https://x.blob.vercel-storage.com/k" }), { status: opts.putStatus ?? 200 });
    }
    if (url.endsWith("/api/contribute/confirm")) {
      calls.push("confirm");
      if (opts.failAt === "confirm") throw new Error("offline");
      return new Response(JSON.stringify({ id: "r", status: "verified" }), { status: 200 });
    }
    return new Response(null, { status: 404 });
  };
  return { calls, fetchFn };
}

describe("offlineQueue v5 — no se pierde ninguna grabación", () => {
  beforeEach(async () => {
    await clear();
  });

  it("retroceso con fluctuación entre 50 % y 100 % del retardo base", () => {
    for (let a = 1; a <= 8; a++) {
      const baseDelay = computeNextRetryDelay(a);
      expect(computeRetryDelayWithJitter(a, () => 0)).toBe(baseDelay / 2);
      expect(computeRetryDelayWithJitter(a, () => 1)).toBe(baseDelay);
      const mid = computeRetryDelayWithJitter(a, () => 0.5);
      expect(mid).toBeGreaterThan(baseDelay / 2);
      expect(mid).toBeLessThan(baseDelay);
    }
  });

  it("clasifica errores permanentes sin tratarlos como pérdida", () => {
    expect(isPermanentUploadError("upload_url_404")).toBe(true);
    expect(isPermanentUploadError("upload_url_403")).toBe(true);
    expect(isPermanentUploadError("storage_put_413")).toBe(true);
    expect(isPermanentUploadError("missing_local_blob")).toBe(true);
    expect(isPermanentUploadError("upload_url_429")).toBe(false);
    expect(isPermanentUploadError("upload_url_503")).toBe(false);
    expect(isPermanentUploadError("confirm_400")).toBe(false); // se re-sube entero
    expect(isPermanentUploadError("offline")).toBe(false);
  });

  it("un error permanente marca la grabación pero NUNCA la borra", async () => {
    await enqueueRecording(item("aaaaaaaa-0000-4000-8000-000000000001"));
    await markRecordingAttemptFailed("aaaaaaaa-0000-4000-8000-000000000001", "upload_url_404", 0);
    const q = await getQueue();
    expect(q).toHaveLength(1);
    expect(q[0]?.needs_attention).toBe(true);
    expect(q[0]?.next_retry_at).toBe(60 * 60_000);
    expect(await getQueuedBlob("aaaaaaaa-0000-4000-8000-000000000001")).toBeDefined();
  });

  it("corte en cada paso (upload-url, PUT, confirm): la grabación sigue en la cola y se envía después", async () => {
    for (const step of ["upload-url", "put", "confirm"] as const) {
      await clear();
      const uuid = `bbbbbbbb-0000-4000-8000-00000000000${["upload-url", "put", "confirm"].indexOf(step)}`;
      await enqueueRecording(item(uuid, `audio-${step}`));
      const cut = server({ failAt: step });
      const r1 = await processQueueSerial({ force: true, deps: { fetchFn: cut.fetchFn } });
      expect(r1.sentCount).toBe(0);
      expect(await getQueue()).toHaveLength(1);
      expect(await getQueuedBlob(uuid)).toBeDefined();

      const ok = server();
      const r2 = await processQueueSerial({ force: true, deps: { fetchFn: ok.fetchFn } });
      expect(r2.sentCount).toBe(1);
      expect(ok.calls).toEqual(["upload-url", "put", "confirm"]);
      expect(await getQueue()).toHaveLength(0);
      expect(await getQueuedBlob(uuid)).toBeUndefined();
    }
  });

  it("409 del almacenamiento (ya confirmada) no es fallo: se confirma y se limpia", async () => {
    await enqueueRecording(item("cccccccc-0000-4000-8000-000000000001"));
    const s = server({ putStatus: 409 });
    const r = await processQueueSerial({ force: true, deps: { fetchFn: s.fetchFn } });
    expect(r.sentCount).toBe(1);
    expect(s.calls).toEqual(["upload-url", "put", "confirm"]);
    expect(await getQueue()).toHaveLength(0);
  });

  it("recuperación tras cerrar el navegador: la cola persiste en IndexedDB", async () => {
    await enqueueRecording(item("dddddddd-0000-4000-8000-000000000001"));
    await enqueueRecording(item("dddddddd-0000-4000-8000-000000000002"));
    // «reabrir»: solo se lee lo persistido
    const q = await getQueue();
    expect(q.map((x) => x.client_uuid).sort()).toEqual([
      "dddddddd-0000-4000-8000-000000000001",
      "dddddddd-0000-4000-8000-000000000002",
    ]);
    const s = server();
    const r = await processQueueSerial({ force: true, deps: { fetchFn: s.fetchFn } });
    expect(r.sentCount).toBe(2);
    expect(r.remaining).toBe(0);
  });

  it("sin forzar, respeta next_retry_at (no martillea el servidor)", async () => {
    await enqueueRecording(item("eeeeeeee-0000-4000-8000-000000000001"));
    await markRecordingAttemptFailed("eeeeeeee-0000-4000-8000-000000000001", "offline", Date.now(), () => 1);
    const s = server();
    const r = await processQueueSerial({ deps: { fetchFn: s.fetchFn } });
    expect(r.sentCount).toBe(0);
    expect(s.calls).toHaveLength(0);
    const wait = msUntilNextRetry(await getQueue());
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(2000);
  });

  it("msUntilNextRetry y control de cuota", () => {
    expect(msUntilNextRetry([], 0)).toBeNull();
    expect(msUntilNextRetry([{ next_retry_at: 500 }, { next_retry_at: 200 }], 100)).toBe(100);
    expect(msUntilNextRetry([{ next_retry_at: 50 }], 100)).toBe(0);
    expect(hasRoomFor(undefined, 500_000)).toBe(true);
    expect(hasRoomFor({ usage: 0, quota: 100 * 1024 * 1024 }, 500_000)).toBe(true);
    expect(hasRoomFor({ usage: 99 * 1024 * 1024, quota: 100 * 1024 * 1024 }, 500_000)).toBe(false);
  });

  it("rechaza encolar si no hay espacio (aviso claro) sin dejar basura", async () => {
    const nav = globalThis.navigator as unknown as { storage?: unknown };
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { ...nav, storage: { estimate: async () => ({ usage: 999_000, quota: 1_000_000 }) } },
    });
    try {
      await expect(enqueueRecording(item("ffffffff-0000-4000-8000-000000000001"))).rejects.toBeInstanceOf(
        StorageQuotaError
      );
      expect(await getQueue()).toHaveLength(0);
    } finally {
      if (original) Object.defineProperty(globalThis, "navigator", original);
    }
  });
});
