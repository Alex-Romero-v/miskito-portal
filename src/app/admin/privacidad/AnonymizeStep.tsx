"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AnonymizeStep({ approvedIds, totalBytes }: { approvedIds: string[]; totalBytes: number }) {
  const router = useRouter();
  const [engine, setEngine] = useState<"seed_vc_v1_xlsr" | "rvc_v2_local">("seed_vc_v1_xlsr");
  const [marking, setMarking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const mark = async () => {
    if (approvedIds.length === 0 || marking) return;
    if (!window.confirm(`¿Marcar ${approvedIds.length} grabaciones aprobadas como anonimizadas con ${engine}?`)) {
      return;
    }
    setMarking(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/recordings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: approvedIds, status: "anonymized", anon_engine: engine }),
      });
      if (res.ok) {
        const data = (await res.json()) as { updated: number };
        setMsg({ ok: true, text: `Se marcaron ${data.updated} grabaciones como anonimizadas.` });
        router.refresh();
      } else {
        setMsg({ ok: false, text: "No se pudo actualizar el estado. Intenta de nuevo." });
      }
    } catch {
      setMsg({ ok: false, text: "Sin conexión con el servidor. Intenta de nuevo." });
    } finally {
      setMarking(false);
    }
  };

  if (approvedIds.length === 0) {
    return <p className="small-copy">No hay grabaciones aprobadas pendientes de marcar.</p>;
  }

  return (
    <>
      <p className="small-copy">
        {approvedIds.length} aprobadas ({formatMb(totalBytes)}).
      </p>
      <label className="field-label mt-3" htmlFor="anon-engine">
        Motor utilizado
      </label>
      <div className="row-actions">
        <select
          id="anon-engine"
          className="input-ctrl flex-1"
          value={engine}
          onChange={(e) => setEngine(e.target.value as "seed_vc_v1_xlsr" | "rvc_v2_local")}
        >
          <option value="seed_vc_v1_xlsr">seed_vc_v1_xlsr</option>
          <option value="rvc_v2_local">rvc_v2_local</option>
        </select>
        <button type="button" className="btn-primary" disabled={marking} onClick={() => void mark()}>
          {marking ? "Guardando…" : "Marcar"}
        </button>
      </div>
      {msg && (
        <p className={`${msg.ok ? "text-ok" : "text-danger"} small-copy mt-2`} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      )}
    </>
  );
}
