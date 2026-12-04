"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface ExportClientProps {
  approvedIds: string[];
  approvedCount: number;
  totalBytes: number;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ExportClient({
  approvedIds,
  approvedCount,
  totalBytes,
}: ExportClientProps) {
  const router = useRouter();
  const [unitId, setUnitId] = useState("");
  const [engine, setEngine] = useState<"seed_vc_v1_xlsr" | "rvc_v2_local">(
    "seed_vc_v1_xlsr"
  );
  const [marking, setMarking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const qs = unitId.trim() ? `?unit_id=${encodeURIComponent(unitId.trim())}` : "";

  const handleMarkAnonymized = async () => {
    if (approvedIds.length === 0 || marking) return;
    if (
      !window.confirm(
        `¿Marcar ${approvedIds.length} grabaciones aprobadas como anonimizadas con ${engine}?`
      )
    ) {
      return;
    }
    setMarking(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/recordings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: approvedIds,
          status: "anonymized",
          anon_engine: engine,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { updated: number };
        setStatusMsg(`Se marcaron ${data.updated} grabaciones como anonimizadas.`);
        router.refresh();
      } else {
        setStatusMsg("No se pudo actualizar el estado en lote.");
      }
    } finally {
      setMarking(false);
    }
  };

  return (
    <section className="section-block">
      <p className="eyebrow">Paso a anonimización.</p>
      <h1 className="h2">Exportar audios aprobados</h1>

      <div className="card mt-6">
        <p className="lead">
          Se exportarán <strong>{approvedCount} audios aprobados</strong> (
          {formatMb(totalBytes)}).
        </p>

        <label className="field-label mt-4" htmlFor="export-unit">
          Filtrar por unidad (opcional)
        </label>
        <input
          id="export-unit"
          className="input-ctrl input-sm"
          placeholder="Ej. unidad_01"
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
        />

        <div className="row-actions mt-6">
          <a
            href={`/api/admin/export/manifest${qs}`}
            className="btn-primary"
            download="export_manifest.json"
          >
            Descargar export_manifest.json
          </a>
          {approvedCount > 0 && approvedCount <= 50 && (
            <a
              href={`/api/admin/export/zip${qs}`}
              className="btn-secondary"
              download="voz_miskito_aprobados.zip"
            >
              Descargar .zip ({approvedCount} audios)
            </a>
          )}
        </div>

        {approvedCount > 50 && (
          <p className="small-copy mt-3">
            Hay más de 50 audios aprobados. Usa export_manifest.json (URLs firmadas de 30 min) para descargarlos sin agotar el tiempo de la función.
          </p>
        )}
      </div>

      <div className="card mt-6">
        <h2 className="h3">Marcar lote como anonimizado</h2>
        <p className="small-copy mt-2">
          Usa esta acción únicamente cuando el Sistema C haya terminado de generar las voces anónimas.
        </p>

        <label className="field-label mt-4" htmlFor="anon-engine">
          Motor utilizado
        </label>
        <select
          id="anon-engine"
          className="input-ctrl input-sm"
          value={engine}
          onChange={(e) =>
            setEngine(e.target.value as "seed_vc_v1_xlsr" | "rvc_v2_local")
          }
        >
          <option value="seed_vc_v1_xlsr">seed_vc_v1_xlsr</option>
          <option value="rvc_v2_local">rvc_v2_local</option>
        </select>

        <button
          type="button"
          className="btn-neutral mt-4"
          disabled={approvedIds.length === 0 || marking}
          onClick={() => void handleMarkAnonymized()}
        >
          {marking ? "Actualizando…" : "Marcar como anonimizadas"}
        </button>

        {statusMsg && (
          <p className="text-ok mt-3" role="status">
            {statusMsg}
          </p>
        )}
      </div>
    </section>
  );
}
