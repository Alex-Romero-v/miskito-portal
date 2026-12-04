"use client";

import { useState } from "react";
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
  const [failedIds, setFailedIds] = useState<string[]>([]);

  const handleDryRun = async () => {
    setDryRunInfo(null);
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
    }
  };

  const executePurge = async (subsetIds?: string[]) => {
    setRunning(true);
    setResultMsg(null);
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
        setResultMsg("No se pudo ejecutar la purga.");
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="section-block">
      <p className="eyebrow">Privacidad biométrica.</p>
      <h1 className="h2">Purga física de voces originales</h1>
      <p className="lead mt-2">
        Solo se muestran grabaciones en estado <strong>anonymized</strong> que aún conservan el archivo original en R2.
      </p>

      <div className="row-actions mt-6">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleDryRun()}
        >
          Ver qué se borraría
        </button>
        <button
          type="button"
          className="btn-danger"
          disabled={items.length === 0}
          onClick={() => setDialogOpen(true)}
        >
          Eliminar voces originales ({items.length})
        </button>
      </div>

      {dryRunInfo && (
        <p className="small-copy mt-4" role="status">
          {dryRunInfo}
        </p>
      )}
      {resultMsg && (
        <p className="text-ok mt-4" role="status">
          {resultMsg}
        </p>
      )}
      {failedIds.length > 0 && (
        <div className="card mt-4">
          <p className="text-danger">
            Fallaron {failedIds.length} archivos al borrar en R2.
          </p>
          <button
            type="button"
            className="btn-secondary mt-3"
            disabled={running}
            onClick={() => void executePurge(failedIds)}
          >
            Reintentar fallidos
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card mt-6">
          <p className="lead">No hay archivos crudos pendientes de purga.</p>
        </div>
      ) : (
        <div className="table-wrap mt-6">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Frase (miskito)</th>
                <th>Motor</th>
                <th>Tamaño</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.anon_code}</td>
                  <td>{item.text_mi}</td>
                  <td>{item.anon_engine ?? "—"}</td>
                  <td>
                    {item.raw_mi_bytes
                      ? `${Math.round(item.raw_mi_bytes / 1024)} KB`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialogOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar eliminación de voces originales"
        >
          <div className="sheet-panel">
            <h2 className="h3">Confirmar purga definitiva</h2>
            <p className="lead mt-3">
              Se borrarán {items.length} archivos.{" "}
              <strong>No se puede deshacer.</strong> Escribe ELIMINAR para continuar.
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
                {running ? "Eliminando…" : "Confirmar purga"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
