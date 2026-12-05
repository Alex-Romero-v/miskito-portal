"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface PurgeCandidate {
  id: string;
  anon_code: string;
  text_mi: string;
  raw_mi_bytes: number | null;
  anon_engine: string | null;
  created_at: string;
}

export default function PrivacyClient({ items }: { items: PurgeCandidate[] }) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [running, setRunning] = useState(false);
  const [dryRunInfo, setDryRunInfo] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!dialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !running) {
        setDialogOpen(false);
        setConfirmText("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, running]);

  const handleDryRun = async () => {
    setDryRunInfo(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/recordings/purge-raw?dry_run=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          eligible_count: number;
          total_bytes: number;
        };
        const mb = (data.total_bytes / (1024 * 1024)).toFixed(2);
        setDryRunInfo(
          `Simulacro: se eliminarían ${data.eligible_count} archivos crudos (${mb} MB).`
        );
      } else {
        setErrorMsg("No se pudo ejecutar el simulacro.");
      }
    } catch {
      setErrorMsg("Error de red al ejecutar el simulacro.");
    }
  };

  const executePurge = async (subsetIds?: string[]) => {
    setRunning(true);
    setResultMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/recordings/purge-raw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: "ELIMINAR",
          ...(subsetIds && subsetIds.length > 0 ? { ids: subsetIds } : {}),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          purged_count: number;
          failed_ids: string[];
          purged_at: string;
        };
        setResultMsg(
          `Se eliminaron ${data.purged_count} archivos originales el ${new Date(
            data.purged_at
          ).toLocaleString()}.`
        );
        setFailedIds(data.failed_ids);
        setDialogOpen(false);
        setConfirmText("");
        router.refresh();
      } else {
        setErrorMsg("No se pudo ejecutar la purga.");
      }
    } catch {
      setErrorMsg("Error de red al ejecutar la purga.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mt-2">
      {items.length === 0 ? (
        <p className="small-copy">No hay voces originales pendientes de borrar.</p>
      ) : (
        <>
          <p className="small-copy">
            {items.length} archivos originales ya anonimizados o en papelera. Borrarlos no se puede deshacer.
          </p>
          <div className="review-card-actions mt-3">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleDryRun()}
            >
              Simular
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() => setDialogOpen(true)}
            >
              Borrar ({items.length})
            </button>
          </div>
        </>
      )}

      {dryRunInfo && (
        <p className="small-copy mt-3" role="status">
          {dryRunInfo}
        </p>
      )}
      {resultMsg && (
        <p className="text-ok small-copy mt-3" role="status">
          {resultMsg}
        </p>
      )}
      {errorMsg && (
        <p className="text-danger small-copy mt-3" role="alert">
          {errorMsg}
        </p>
      )}
      {failedIds.length > 0 && (
        <div className="mt-3">
          <p className="text-danger small-copy">
            Fallaron {failedIds.length} archivos al borrar.
          </p>
          <button
            type="button"
            className="btn-secondary btn-compact mt-2"
            disabled={running}
            onClick={() => void executePurge(failedIds)}
          >
            Reintentar fallidos
          </button>
        </div>
      )}

      {items.length > 0 && (
        <details className="fold mt-3">
          <summary>Ver lista</summary>
          <ul className="mini-list">
            {items.map((item) => (
              <li key={item.id} className="mini-row">
                <div className="mini-row-main">
                  <span>{item.text_mi}</span>
                  <span className="small-copy">
                    {item.anon_code} · {item.anon_engine ?? "—"}
                    {item.raw_mi_bytes
                      ? ` · ${Math.round(item.raw_mi_bytes / 1024)} KB`
                      : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {dialogOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar eliminación de voces originales"
        >
          <div className="sheet-panel">
            <h2 className="h3">Borrar voces originales</h2>
            <p className="lead mt-3">
              Se borrarán {items.length} archivos.{" "}
              <strong>No se puede deshacer.</strong> Escribe ELIMINAR para confirmar.
            </p>
            <input
              type="text"
              className="input-ctrl mt-4"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="ELIMINAR"
              aria-label="Escribe ELIMINAR para confirmar"
            />
            <div className="row-actions mt-6">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setDialogOpen(false);
                  setConfirmText("");
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={confirmText !== "ELIMINAR" || running}
                onClick={() => void executePurge()}
              >
                {running ? "Borrando…" : "Borrar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
