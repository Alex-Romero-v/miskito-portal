"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zipSync } from "fflate";
import { buildCsv } from "@/lib/csv";
import { sha256Hex } from "@/lib/sha256";

interface ExportClientProps {
  approvedIds: string[];
  approvedCount: number;
  totalBytes: number;
  purgeCount?: number;
  children?: React.ReactNode;
}

interface ManifestItem {
  id: string;
  client_uuid: string;
  filename: string;
  status: string;
  prompt_id: string | null;
  prompt_text_version: number | null;
  prompt_current_text_version: number | null;
  prompt_text_matches_current: boolean | null;
  prompt_text_changed_at: string | null;
  prompt_previous_text_mi: string | null;
  prompt_previous_text_es: string | null;
  unit_id: string | null;
  source_type: string;
  text_es: string;
  text_mi: string;
  literal_gloss: string | null;
  grammar_note: string | null;
  anon_code: string;
  dialect_region: string | null;
  invite_link_label: string | null;
  invite_link_token: string | null;
  raw_mi_mime: string | null;
  raw_mi_bytes: number | null;
  raw_mi_ms: number | null;
  raw_mi_sha256: string | null;
  sha256_verified: boolean;
  storage_provider: string;
  anon_engine: string | null;
  review_notes: string | null;
  device_info: unknown;
  recorded_at: string | null;
  created_at: string;
  reviewed_at: string | null;
  deleted_at: string | null;
  url: string | null;
}

interface ManifestPageResponse {
  page: number;
  total: number;
  total_pages: number;
  total_bytes: number;
  has_more: boolean;
  items: ManifestItem[];
}

const MAX_ITEMS_PER_ZIP = 80;
const MAX_BYTES_PER_ZIP = 35 * 1024 * 1024; // 35 MB por lote ZIP para cuidar RAM del navegador

const CSV_HEADERS = [
  "file",
  "id",
  "client_uuid",
  "status",
  "prompt_id",
  "prompt_text_version",
  "prompt_current_text_version",
  "prompt_text_matches_current",
  "prompt_text_changed_at",
  "prompt_previous_text_mi",
  "prompt_previous_text_es",
  "unit_id",
  "source_type",
  "text_es",
  "text_mi",
  "literal_gloss",
  "grammar_note",
  "anon_code",
  "dialect_region",
  "invite_link_label",
  "raw_mi_mime",
  "raw_mi_bytes",
  "raw_mi_ms",
  "raw_mi_sha256",
  "sha256_verified",
  "review_notes",
  "device_info",
  "created_at",
] as const;

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function ExportClient({
  approvedIds,
  approvedCount,
  totalBytes,
  purgeCount = 0,
  children,
}: ExportClientProps) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState("approved");
  const [privacyOpen, setPrivacyOpen] = useState(false);

  useEffect(() => {
    if (window.location.hash === "#privacidad") setPrivacyOpen(true);
  }, []);
  const [unitId, setUnitId] = useState("");
  const [contributor, setContributor] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const [filteredCount, setFilteredCount] = useState<number>(approvedCount);
  const [filteredBytes, setFilteredBytes] = useState<number>(totalBytes);

  // Estado de generación de ZIP en navegador
  const [zipRunning, setZipRunning] = useState(false);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);

  const [engine, setEngine] = useState<"seed_vc_v1_xlsr" | "rvc_v2_local">(
    "seed_vc_v1_xlsr"
  );
  const [marking, setMarking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const buildFilterQuery = useCallback(
    (extra?: Record<string, string>) => {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set("status", statusFilter);
      if (unitId.trim()) qs.set("unit_id", unitId.trim());
      if (contributor.trim()) qs.set("contributor", contributor.trim());
      if (fromDate) qs.set("from", new Date(fromDate).toISOString());
      if (toDate) qs.set("to", new Date(`${toDate}T23:59:59.999Z`).toISOString());
      if (includeDeleted) qs.set("include_deleted", "1");
      if (extra) {
        for (const [k, v] of Object.entries(extra)) qs.set(k, v);
      }
      return qs.toString();
    },
    [contributor, fromDate, includeDeleted, statusFilter, toDate, unitId]
  );

  // Actualizar conteo en vivo al cambiar filtros
  useEffect(() => {
    let active = true;
    const qs = buildFilterQuery({ meta_only: "1" });
    fetch(`/api/admin/export/manifest?${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { total?: number; total_bytes?: number } | null) => {
        if (!active || !data) return;
        setFilteredCount(data.total ?? 0);
        setFilteredBytes(data.total_bytes ?? 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [buildFilterQuery]);

  /**
   * Descarga todas las páginas del manifiesto y construye lotes ZIP en el navegador
   * del administrador, sin chocar con el límite de 10 s de Vercel Hobby.
   */
  const handleBrowserZipExport = async () => {
    if (zipRunning) return;
    setZipRunning(true);
    setZipError(null);
    setZipProgress("Obteniendo lista paginada de grabaciones…");

    try {
      const allItems: ManifestItem[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const qs = buildFilterQuery({ page: String(page), limit: "100" });
        const res = await fetch(`/api/admin/export/manifest?${qs}`);
        if (!res.ok) throw new Error(`Error al leer manifiesto (${res.status})`);
        const data = (await res.json()) as ManifestPageResponse;
        allItems.push(...data.items);
        hasMore = data.has_more;
        page++;
      }

      if (allItems.length === 0) {
        setZipProgress("No hay audios con los filtros seleccionados.");
        return;
      }

      let partIndex = 1;
      let currentFiles: Record<string, Uint8Array> = {};
      let currentMeta: Array<Record<string, unknown>> = [];
      let currentBytes = 0;
      let downloaded = 0;
      let failed = 0;

      const flushZipPart = () => {
        if (currentMeta.length === 0) return;
        currentFiles["metadata.json"] = new TextEncoder().encode(
          JSON.stringify(currentMeta, null, 2)
        );
        currentFiles["metadata.csv"] = new TextEncoder().encode(
          buildCsv(CSV_HEADERS, currentMeta)
        );
        const zipped = zipSync(currentFiles, { level: 0 });
        const partName = `voz_miskito_lote_${String(partIndex).padStart(2, "0")}.zip`;
        triggerDownload(
          new Blob([new Uint8Array(zipped)], { type: "application/zip" }),
          partName
        );
        partIndex++;
        currentFiles = {};
        currentMeta = [];
        currentBytes = 0;
      };

      for (const item of allItems) {
        downloaded++;
        setZipProgress(
          `Descargando ${downloaded} de ${allItems.length} (${item.filename})…`
        );

        let bytes: Uint8Array | null = null;
        if (item.url) {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const r = await fetch(item.url);
              if (r.ok) {
                bytes = new Uint8Array(await r.arrayBuffer());
                break;
              }
            } catch {
              // reintento
            }
          }
        }

        if (!bytes) {
          failed++;
          continue;
        }

        // Comprobación opcional de SHA-256 en navegador
        let hashOk = true;
        if (item.raw_mi_sha256) {
          const actual = await sha256Hex(bytes);
          hashOk = actual === item.raw_mi_sha256;
        }

        if (
          currentMeta.length >= MAX_ITEMS_PER_ZIP ||
          (currentBytes > 0 && currentBytes + bytes.byteLength > MAX_BYTES_PER_ZIP)
        ) {
          flushZipPart();
        }

        currentFiles[`audio/${item.filename}`] = bytes;
        currentBytes += bytes.byteLength;
        currentMeta.push({
          file: `audio/${item.filename}`,
          id: item.id,
          client_uuid: item.client_uuid,
          status: item.status,
          prompt_id: item.prompt_id,
          prompt_text_version: item.prompt_text_version ?? null,
          prompt_current_text_version: item.prompt_current_text_version ?? null,
          prompt_text_matches_current: item.prompt_text_matches_current ?? null,
          prompt_text_changed_at: item.prompt_text_changed_at ?? null,
          prompt_previous_text_mi: item.prompt_previous_text_mi ?? null,
          prompt_previous_text_es: item.prompt_previous_text_es ?? null,
          unit_id: item.unit_id,
          source_type: item.source_type,
          text_es: item.text_es,
          text_mi: item.text_mi,
          literal_gloss: item.literal_gloss,
          grammar_note: item.grammar_note,
          anon_code: item.anon_code,
          dialect_region: item.dialect_region,
          invite_link_label: item.invite_link_label,
          raw_mi_mime: item.raw_mi_mime,
          raw_mi_bytes: item.raw_mi_bytes,
          raw_mi_ms: item.raw_mi_ms,
          raw_mi_sha256: item.raw_mi_sha256,
          sha256_verified: item.sha256_verified && hashOk,
          review_notes: item.review_notes,
          device_info: item.device_info,
          created_at: item.created_at,
        });
      }

      flushZipPart();
      setZipProgress(
        `Listo: se empaquetaron ${allItems.length - failed} audios en ${partIndex - 1} archivo(s) ZIP` +
          (failed > 0 ? ` (${failed} fallidos).` : ".")
      );
    } catch (err) {
      setZipError(
        err instanceof Error ? err.message : "Error al generar ZIP en el navegador."
      );
    } finally {
      setZipRunning(false);
    }
  };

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
      <h1 className="admin-title">Exportar</h1>

      <label className="field-label mt-4" htmlFor="exp-status">
        Qué grabaciones
      </label>
      <select
        id="exp-status"
        className="input-ctrl"
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value)}
      >
        <option value="approved">Aprobadas</option>
        <option value="anonymized">Anonimizadas</option>
        <option value="verified">Pendientes de revisar</option>
        <option value="rejected">Rechazadas</option>
        <option value="all">Todas</option>
      </select>

      <p className="small-copy mt-3">
        {filteredCount} grabaciones · {formatMb(filteredBytes)}
      </p>

      <div className="stack-2 mt-3">
        <button
          type="button"
          className="btn-primary btn-full"
          disabled={zipRunning || filteredCount === 0}
          onClick={() => void handleBrowserZipExport()}
        >
          {zipRunning ? "Preparando ZIP…" : "Descargar ZIP"}
        </button>
        <a
          href={`/api/admin/export/manifest?${buildFilterQuery({ format: "csv", limit: "all" })}`}
          className="btn-secondary btn-full"
          download="voz_miskito_manifiesto.csv"
        >
          Descargar lista (CSV)
        </a>
      </div>

      {zipProgress && (
        <p className="text-ok small-copy mt-3" role="status">
          {zipProgress}
        </p>
      )}
      {zipError && (
        <p className="text-danger small-copy mt-3" role="alert">
          {zipError}
        </p>
      )}

      <details className="fold mt-4">
        <summary>Más filtros y formatos</summary>
        <div className="form-row-2 mt-2">
          <div>
            <label className="field-label" htmlFor="export-unit">
              Tema (unit_id)
            </label>
            <input
              id="export-unit"
              className="input-ctrl"
              placeholder="Ej. unidad_01"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="exp-contrib">
              Código de colaborador
            </label>
            <input
              id="exp-contrib"
              className="input-ctrl"
              placeholder="Ej. VOZ-412"
              value={contributor}
              onChange={(e) => setContributor(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="exp-from">
              Desde
            </label>
            <input
              id="exp-from"
              type="date"
              className="input-ctrl"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="exp-to">
              Hasta
            </label>
            <input
              id="exp-to"
              type="date"
              className="input-ctrl"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>
        <label className="check-row mt-2">
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
          />
          <span>Incluir papelera</span>
        </label>
        <a
          href={`/api/admin/export/manifest?${buildFilterQuery({ format: "json", download: "1", limit: "200" })}`}
          className="link-btn"
          download="export_manifest.json"
        >
          Descargar manifiesto JSON
        </a>
        <p className="small-copy mt-2">
          El ZIP se arma en tu navegador en lotes (máx. 80 audios / 35 MB). Cada lote incluye metadata.json y metadata.csv con SHA-256 y versión del texto.
        </p>
      </details>

      <details
        id="privacidad"
        className="fold"
        open={privacyOpen}
        onToggle={(e) => setPrivacyOpen(e.currentTarget.open)}
      >
        <summary>
          Privacidad{purgeCount > 0 ? ` · ${purgeCount} por borrar` : ""}
        </summary>
        <p className="small-copy mt-1">
          Después de exportar y anonimizar en tu equipo: 1) márcalas como anonimizadas, 2) borra las voces originales.
        </p>

        <h2 className="h3 mt-4">1. Marcar como anonimizadas</h2>
        <p className="small-copy mt-1">
          {approvedCount} aprobadas ({formatMb(totalBytes)}).
        </p>
        <div className="row-actions mt-2">
          <select
            id="anon-engine"
            aria-label="Motor utilizado"
            className="input-ctrl flex-1"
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
            className="btn-secondary"
            disabled={approvedIds.length === 0 || marking}
            onClick={() => void handleMarkAnonymized()}
          >
            {marking ? "Guardando…" : "Marcar"}
          </button>
        </div>
        {statusMsg && (
          <p className="text-ok small-copy mt-2" role="status">
            {statusMsg}
          </p>
        )}

        <h2 className="h3 mt-6">2. Borrar voces originales</h2>
        {children}
      </details>
    </section>
  );
}
