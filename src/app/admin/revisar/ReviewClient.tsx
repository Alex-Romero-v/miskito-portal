"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceInfo } from "@/lib/schema";

interface RecordingRow {
  id: string;
  client_uuid: string;
  prompt_id: string | null;
  unit_id: string | null;
  source_type: string;
  text_es: string;
  text_mi: string;
  literal_gloss: string | null;
  grammar_note: string | null;
  raw_mi_key: string | null;
  raw_mi_mime: string | null;
  raw_mi_bytes: number | null;
  raw_mi_ms: number | null;
  raw_mi_sha256: string | null;
  sha256_verified: boolean;
  storage_provider: string;
  device_info: DeviceInfo | null;
  status: string;
  anon_engine: string | null;
  review_notes: string | null;
  deleted_at: string | null;
  created_at: string;
  anon_code: string;
  invite_link_label: string | null;
}

const STATUS_FILTERS = [
  { key: "verified", label: "Verificadas" },
  { key: "approved", label: "Aprobadas" },
  { key: "anonymized", label: "Anonimizadas" },
  { key: "rejected", label: "Rechazadas" },
  { key: "received", label: "Recibidas" },
  { key: "uploading", label: "Subiendo" },
  { key: "all", label: "Todas" },
];

const STATUS_LABELS: Record<string, string> = {
  uploading: "Subiendo",
  received: "Recibida",
  verified: "Verificada",
  approved: "Aprobada",
  anonymized: "Anonimizada",
  rejected: "Rechazada",
};

export default function ReviewClient() {
  const [statusFilter, setStatusFilter] = useState("verified");
  const [unitFilter, setUnitFilter] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [items, setItems] = useState<RecordingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  // Estado del formulario de edición para el ítem seleccionado
  const [editMi, setEditMi] = useState("");
  const [editEs, setEditEs] = useState("");
  const [editGloss, setEditGloss] = useState("");
  const [editGrammar, setEditGrammar] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // Reproductor
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<0.75 | 1>(1);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const selected = items[selectedIdx] ?? null;

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set("status", statusFilter);
      if (unitFilter.trim()) qs.set("unit_id", unitFilter.trim());
      if (includeDeleted) qs.set("include_deleted", "1");
      const res = await fetch(`/api/admin/recordings?${qs.toString()}`);
      if (!res.ok) throw new Error("fetch_failed");
      const data = (await res.json()) as { items: RecordingRow[] };
      setItems(data.items);
      setSelectedIdx(0);
    } catch {
      setErrorMsg("No se pudieron cargar las grabaciones.");
    } finally {
      setLoading(false);
    }
  }, [includeDeleted, statusFilter, unitFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const fetchPlayUrl = useCallback(async (recordingId: string) => {
    try {
      const res = await fetch(`/api/admin/recordings/${recordingId}/play`);
      if (!res.ok) {
        setAudioUrl(null);
        return;
      }
      const data = (await res.json()) as { url: string };
      setAudioUrl(data.url);
    } catch {
      setAudioUrl(null);
    }
  }, []);

  useEffect(() => {
    if (!selected) {
      setAudioUrl(null);
      return;
    }
    setEditMi(selected.text_mi);
    setEditEs(selected.text_es);
    setEditGloss(selected.literal_gloss ?? "");
    setEditGrammar(selected.grammar_note ?? "");
    setEditNotes(selected.review_notes ?? "");
    setProgress(0);
    setIsPlaying(false);
    if (selected.raw_mi_key) {
      void fetchPlayUrl(selected.id);
    } else {
      setAudioUrl(null);
    }
  }, [fetchPlayUrl, selected]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      void el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [audioUrl, playbackRate]);

  const applyDecision = useCallback(
    async (nextStatus: "approved" | "rejected") => {
      if (!selected || saving) return;
      setSaving(true);
      try {
        const res = await fetch(`/api/admin/recordings/${selected.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            text_mi: editMi.trim(),
            text_es: editEs.trim(),
            literal_gloss: editGloss.trim() || null,
            grammar_note: editGrammar.trim() || null,
            review_notes: editNotes.trim() || null,
          }),
        });
        if (res.ok) {
          setItems((prev) => prev.filter((r) => r.id !== selected.id));
        }
      } finally {
        setSaving(false);
      }
    },
    [editEs, editGloss, editGrammar, editMi, editNotes, saving, selected]
  );

  const handleSoftDelete = async () => {
    if (!selected || saving) return;
    if (
      !window.confirm(
        "¿Mover esta grabación a la papelera (borrado lógico)? El audio seguirá protegido hasta que ejecutes una purga física con ELIMINAR."
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/recordings/${selected.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await loadList();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/recordings/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restore: true }),
      });
      if (res.ok) {
        await loadList();
      }
    } finally {
      setSaving(false);
    }
  };

  // Atajos de teclado: Espacio, A, R, J, K
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "a") {
        void applyDecision("approved");
      } else if (e.key.toLowerCase() === "r") {
        void applyDecision("rejected");
      } else if (e.key.toLowerCase() === "j") {
        setSelectedIdx((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key.toLowerCase() === "k") {
        setSelectedIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyDecision, items.length, togglePlay]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const totalSec =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : (selected?.raw_mi_ms ?? 0) / 1000;
    if (totalSec > 0) {
      el.currentTime = ratio * totalSec;
      setProgress(ratio);
    }
  };

  return (
    <section className="section-block">
      <p className="eyebrow">Control de calidad.</p>
      <h1 className="h2">Revisión de grabaciones</h1>

      <div className="filter-bar mt-4">
        <div className="pill-group">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-pill ${statusFilter === f.key ? "filter-pill-active" : ""}`}
              onClick={() => setStatusFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          className="input-ctrl input-sm"
          placeholder="Filtrar por unidad"
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
        />
        <label className="check-row">
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
          />
          <span>Incluir papelera</span>
        </label>
      </div>

      {loading && <p className="small-copy mt-4">Cargando grabaciones…</p>}
      {errorMsg && (
        <div className="card mt-4">
          <p className="text-danger">{errorMsg}</p>
          <button
            type="button"
            className="btn-secondary mt-3"
            onClick={() => void loadList()}
          >
            Reintentar
          </button>
        </div>
      )}

      {!loading && !errorMsg && items.length === 0 && (
        <div className="card mt-4">
          <p className="lead">No hay grabaciones en este estado.</p>
        </div>
      )}

      {!loading && items.length > 0 && (
        <div className="review-grid mt-6">
          <div className="review-list">
            {items.map((rec, idx) => (
              <button
                key={rec.id}
                type="button"
                className={`card review-item ${idx === selectedIdx ? "review-item-active" : ""}`}
                onClick={() => setSelectedIdx(idx)}
              >
                <div className="row-between">
                  <strong>{rec.anon_code}</strong>
                  <span className="small-copy">
                    {STATUS_LABELS[rec.status] ?? rec.status}
                    {rec.deleted_at ? " · Papelera" : ""}
                  </span>
                </div>
                <p className="mt-1">{rec.text_mi}</p>
                <span className="small-copy">{rec.text_es}</span>
              </button>
            ))}
          </div>

          {selected && (
            <div className="card review-detail">
              <div className="row-between">
                <div>
                  <strong>{selected.anon_code}</strong>{" "}
                  {selected.sha256_verified ? (
                    <span className="badge-ok">SHA-256 ✓</span>
                  ) : (
                    <span className="badge-warn">Sin verificar</span>
                  )}
                  {selected.deleted_at && (
                    <span className="badge-danger"> En papelera</span>
                  )}
                </div>
                <span className="small-copy">
                  {selected.raw_mi_ms
                    ? `${(selected.raw_mi_ms / 1000).toFixed(1)} s`
                    : "—"}
                  {selected.raw_mi_bytes
                    ? ` · ${Math.round(selected.raw_mi_bytes / 1024)} KB`
                    : ""}
                </span>
              </div>

              <p className="small-copy mt-2">
                Formato: {selected.raw_mi_mime ?? "—"} · Almacenamiento:{" "}
                {selected.storage_provider}
                {selected.device_info?.ua_short
                  ? ` · ${selected.device_info.ua_short}`
                  : ""}
                {selected.device_info?.connection
                  ? ` (${selected.device_info.connection})`
                  : ""}
              </p>

              {audioUrl ? (
                <div className="player-row mt-4">
                  <audio
                    ref={audioRef}
                    src={audioUrl}
                    preload="metadata"
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      const dur =
                        Number.isFinite(el.duration) && el.duration > 0
                          ? el.duration
                          : (selected.raw_mi_ms ?? 1000) / 1000;
                      setProgress(dur > 0 ? Math.min(1, el.currentTime / dur) : 0);
                    }}
                    onEnded={() => setIsPlaying(false)}
                  />
                  <button
                    type="button"
                    className="play-circle"
                    onClick={togglePlay}
                    aria-label={isPlaying ? "Pausar" : "Reproducir"}
                  >
                    {isPlaying ? "❚❚" : "▶"}
                  </button>
                  <div
                    className="progress-track flex-1 seek-track"
                    onClick={handleSeek}
                    role="slider"
                    aria-label="Posición del audio"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress * 100)}
                    tabIndex={0}
                  >
                    <div
                      className="progress-fill"
                      style={{ transform: `scaleX(${progress})` }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => {
                      const nextRate = playbackRate === 1 ? 0.75 : 1;
                      setPlaybackRate(nextRate);
                      if (audioRef.current) audioRef.current.playbackRate = nextRate;
                    }}
                  >
                    {playbackRate}×
                  </button>
                </div>
              ) : (
                <p className="small-copy mt-4">
                  {selected.raw_mi_key
                    ? "Preparando audio…"
                    : "El audio original ya fue purgado."}
                </p>
              )}

              <label className="field-label mt-4" htmlFor="rev-mi">
                Texto en miskito
              </label>
              <input
                id="rev-mi"
                className="input-ctrl"
                value={editMi}
                onChange={(e) => setEditMi(e.target.value)}
              />

              <label className="field-label mt-3" htmlFor="rev-es">
                Texto en español
              </label>
              <input
                id="rev-es"
                className="input-ctrl"
                value={editEs}
                onChange={(e) => setEditEs(e.target.value)}
              />

              <label className="field-label mt-3" htmlFor="rev-gloss">
                Glosa literal
              </label>
              <input
                id="rev-gloss"
                className="input-ctrl"
                value={editGloss}
                onChange={(e) => setEditGloss(e.target.value)}
              />

              <label className="field-label mt-3" htmlFor="rev-grammar">
                Nota gramatical
              </label>
              <input
                id="rev-grammar"
                className="input-ctrl"
                value={editGrammar}
                onChange={(e) => setEditGrammar(e.target.value)}
              />

              <label className="field-label mt-3" htmlFor="rev-notes">
                Notas de revisión
              </label>
              <input
                id="rev-notes"
                className="input-ctrl"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />

              <div className="row-actions mt-6">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={saving}
                  onClick={() => void applyDecision("rejected")}
                >
                  Rechazar (R)
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={saving}
                  onClick={() => void applyDecision("approved")}
                >
                  Aprobar (A)
                </button>
                {selected.deleted_at ? (
                  <button
                    type="button"
                    className="btn-neutral"
                    disabled={saving}
                    onClick={() => void handleRestore()}
                  >
                    Restaurar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={saving}
                    onClick={() => void handleSoftDelete()}
                  >
                    Papelera
                  </button>
                )}
              </div>
              <p className="small-copy mt-3">
                Atajos: Espacio = reproducir/pausar · A = aprobar · R = rechazar · J/K = siguiente/anterior
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
