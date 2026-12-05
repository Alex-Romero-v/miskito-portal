"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { QueuedRecordingMeta, SentRecordSummary } from "@/lib/offlineQueue";

type EnqueueInput = Parameters<typeof import("@/lib/offlineQueue").enqueueRecording>[0];

const SYNC_TAG = "vm-upload";

/**
 * Estado de la cola sin conexión y sincronización automática.
 * Garantía: una grabación se guarda primero en IndexedDB y solo se borra de
 * allí cuando el servidor confirma (`/api/contribute/confirm` → 200).
 * Disparadores de envío: al abrir, evento `online`, volver a la pestaña,
 * mensaje del service worker (Background Sync si existe) y un temporizador
 * que respeta el retroceso exponencial con fluctuación de cada grabación.
 */
export function useUploadQueue() {
  const [queue, setQueue] = useState<QueuedRecordingMeta[]>([]);
  const [sentHistory, setSentHistory] = useState<SentRecordSummary[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncTotal, setSyncTotal] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [storageWarning, setStorageWarning] = useState(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  const checkStorage = useCallback(async () => {
    try {
      const est = await navigator.storage?.estimate?.();
      if (!mounted.current || !est) return;
      setStorageWarning(Boolean(est.usage && est.quota && est.usage / est.quota > 0.8));
    } catch {
      // navegador sin estimate()
    }
  }, []);

  const refresh = useCallback(async () => {
    const { getQueue, getSentHistory } = await import("@/lib/offlineQueue");
    const [q, s] = await Promise.all([getQueue(), getSentHistory()]);
    if (!mounted.current) return q;
    setQueue(q);
    setSentHistory(s);
    return q;
  }, []);

  const scheduleRef = useRef<(q: QueuedRecordingMeta[]) => void>(() => {});

  const sync = useCallback(
    async (force = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const { getQueue, processQueueSerial } = await import("@/lib/offlineQueue");
      const current = await getQueue();
      if (current.length === 0) return;
      if (mounted.current) {
        setIsSyncing(true);
        setSyncTotal(current.length);
      }
      try {
        await processQueueSerial({ force, onProgress: () => void refresh() });
      } finally {
        const q = await refresh();
        if (mounted.current) setIsSyncing(false);
        scheduleRef.current(q);
        void checkStorage();
      }
    },
    [checkStorage, refresh]
  );

  // Programar el siguiente intento según el próximo `next_retry_at`
  scheduleRef.current = (q: QueuedRecordingMeta[]) => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    if (!mounted.current || q.length === 0) return;
    let min = Infinity;
    for (const item of q) min = Math.min(min, item.next_retry_at);
    const wait = Math.min(15 * 60_000, Math.max(1_000, min - Date.now()));
    retryTimer.current = setTimeout(() => void sync(false), wait);
  };

  const enqueue = useCallback(
    async (item: EnqueueInput) => {
      const { enqueueRecording } = await import("@/lib/offlineQueue");
      await enqueueRecording(item);
      await refresh();
      void checkStorage();
      if (navigator.onLine) {
        void sync(false);
      } else {
        // Background Sync (Chrome Android): el SW avisará cuando vuelva la red
        try {
          const reg = (await navigator.serviceWorker?.ready) as
            | (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } })
            | undefined;
          await reg?.sync?.register(SYNC_TAG);
        } catch {
          // sin Background Sync: basta con el evento `online`
        }
      }
    },
    [checkStorage, refresh, sync]
  );

  useEffect(() => {
    mounted.current = true;
    setIsOnline(navigator.onLine);
    void (async () => {
      const { requestPersistentStorage } = await import("@/lib/offlineQueue");
      void requestPersistentStorage();
      const q = await refresh();
      void checkStorage();
      if (q.length > 0) void sync(false);
    })();

    const onOnline = () => {
      setIsOnline(true);
      void sync(true);
    };
    const onOffline = () => setIsOnline(false);
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void sync(false);
    };
    const onSwMessage = (e: MessageEvent) => {
      if (e.data === "vm-sync") void sync(true);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);
    return () => {
      mounted.current = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [checkStorage, refresh, sync]);

  // Aviso del navegador si se intenta cerrar con grabaciones sin enviar
  useEffect(() => {
    if (queue.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [queue.length]);

  return {
    queue,
    sentHistory,
    isSyncing,
    syncTotal,
    isOnline,
    storageWarning,
    setStorageWarning,
    enqueue,
    sync,
  };
}

export type UploadQueueApi = ReturnType<typeof useUploadQueue>;
