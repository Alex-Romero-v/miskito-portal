"use client";

import { useEffect, useState } from "react";
import Sheet from "@/components/Sheet";
import type { QueuedRecordingMeta, SentRecordSummary } from "@/lib/offlineQueue";
import { STRINGS } from "@/lib/strings.es";

/** Estado de envíos en lenguaje sencillo: enviadas / en el teléfono / con error. */
export default function QueueSheet({
  queue,
  sentHistory,
  isOnline,
  isSyncing,
  onSyncNow,
  onClose,
}: {
  queue: readonly QueuedRecordingMeta[];
  sentHistory: readonly SentRecordSummary[];
  isOnline: boolean;
  isSyncing: boolean;
  onSyncNow: () => void;
  onClose: () => void;
}) {
  // Reloj de 1 s solo mientras la hoja está abierta (para «Nuevo intento en …»)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (queue.length === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [queue.length]);

  const failed = queue.filter((q) => q.needs_attention).length;
  const pending = queue.length;
  const q = STRINGS.queueSheet;

  const itemStatus = (item: QueuedRecordingMeta) => {
    if (item.needs_attention) return q.itemNeedsAttention;
    if (!isOnline) return q.itemWaiting;
    if (isSyncing && item.next_retry_at <= now) return q.itemSending;
    return q.itemRetryIn(Math.max(0, Math.round((item.next_retry_at - now) / 1000)));
  };

  return (
    <Sheet
      label={q.title}
      title={q.title}
      subtitle={pending > 0 ? q.subtitlePending(pending) : q.subtitleAllSent}
      closeLabel={q.closeBtn}
      onClose={onClose}
    >
      <div className="stats-mini">
        <div>
          <strong>{pending}</strong>
          <span>{q.pending}</span>
        </div>
        <div>
          <strong>{sentHistory.length}</strong>
          <span>{q.sent}</span>
        </div>
        <div className={failed > 0 ? "is-danger" : undefined}>
          <strong>{failed}</strong>
          <span>{q.failed}</span>
        </div>
      </div>

      {pending > 0 && (
        <>
          <ul className="queue-list mt-4">
            {queue.slice(0, 50).map((item) => (
              <li key={item.client_uuid} className={item.needs_attention ? "is-danger" : undefined}>
                <span className="queue-item-text">{item.text_mi || q.itemFree}</span>
                <span className="queue-item-status">{itemStatus(item)}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-primary btn-full mt-4"
            disabled={!isOnline || isSyncing}
            onClick={onSyncNow}
          >
            {isOnline ? q.sendNowBtn : q.waitingSignalBtn}
          </button>
        </>
      )}
      <p className="small-copy mt-4">{q.safeNote}</p>
    </Sheet>
  );
}
