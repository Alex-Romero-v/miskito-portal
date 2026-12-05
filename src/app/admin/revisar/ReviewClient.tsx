"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceInfo } from "@/lib/schema";
import { unitLabel } from "@/lib/promptPicker";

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

/** Un solo filtro simple. «Papelera» muestra también las borradas lógicamente. */
const FILTERS = [
  { key: "verified", label: "Por revisar" },
  { key: "approved", label: "Aprobadas" },
  { key: "rejected", label: "Rechazadas" },
  { key: "anonymized", label: "Anonimizadas" },
  { key: "received", label: "Recibidas (sin verificar)" },
  { key: "uploading", label: "Subiendo" },
  { key: "all", label: "Todas" },
  { key: "trash", label: "Todas + papelera" },
];

const STATUS_LABELS: Record<string, string> = {
  uploading: "Subiendo",
  received: "Recibida",
  verified: "Verificada",
  approved: "Aprobada",
  anonymized: "Anonimizada",
  rejected: "Rechazada",
};

export default function ReviewClient({
  initialStatus = "verified",
}: {
  initialStatus?: string;
}) {
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [unitFilter, setUnitFilter] = useState("");
  const includeDeleted = statusFilter === "trash";
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [items, setItems] = useState<RecordingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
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

  const safeIdx = Math.min(selectedIdx, Math.max(0, items.length - 1));
  const selected = items[safeIdx] ?? null;

  const buildQuery = useCallback(
    (cursor?: string) => {
      const qs = new URLSearchParams();
      qs.set("status", statusFilter === "trash" ? "all" : statusFilter);
      if (unitFilter.trim()) qs.set("unit_id", unitFilter.trim());
      if (includeDeleted) qs.set("include_deleted", "1");
      if (cursor) qs.set("cursor", cursor);
      return qs.toString();
    },
    [includeDeleted, statusFilter, unitFilter]
  );

  /** Paginación por cursor (30 por página): el DOM nunca carga cientos de grabaciones de golpe. */
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/admin/recordings?${buildQuery(nextCursor)}`);
      if (!res.ok) throw new Error("fetch_failed");
      const data = (await res.json()) as { items: RecordingRow[]; next_cursor?: string | null };
      setItems((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...data.items.filter((r) => !seen.has(r.id))];
      });
      setNextCursor(data.next_cursor ?? null);
    } catch {
      setActionError("No se pudieron cargar más grabaciones.");
    } finally {
      setLoadingMore(false);
    }
  }, [buildQuery, loadingMore, nextCursor]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/recordings?${buildQuery()}`);
      if (!res.ok) throw new Error("fetch_failed");
      const data = (await res.json()) as { items: RecordingRow[]; next_cursor?: string | null };
      setItems(data.items);
      setNextCursor(data.next_cursor ?? null);
      setSelectedIdx(0);
    } catch {
      setErrorMsg("No se pudieron cargar las grabaciones.");
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Si se revisó todo lo cargado pero quedan más en el servidor, traer la siguiente página
  useEffect(() => {
    if (!loading && items.length === 0 && nextCursor) void loadList();
  }, [items.length, loadList, loading, nextCursor]);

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
    setActionError(null);
    setProgress(0);
    setIsPlaying(false);
    if (!selected.raw_mi_key) {
      setAudioUrl(null);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setAudioUrl(null);
    fetch(`/api/admin/recordings/${selected.id}/play`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ url: string }>) : null))
      .then((data) => {
        if (!active) return;
        setAudioUrl(data?.url ?? null);
      })
      .catch(() => {
        if (active) setAudioUrl(null);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selected]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      void el.play().then(
        () => setIsPlaying(true),
        () => setIsPlaying(false)
      );
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [audioUrl, playbackRate]);

  const applyDecision = useCallback(
    async (nextStatus: "approved" | "rejected") => {
      if (!selected || saving) return;
      if (!editMi.trim() || !editEs.trim()) {
        setActionError("Los textos en miskito y español no pueden quedar vacíos.");
        return;
      }
      setSaving(true);
      setActionError(null);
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
        } else {
          setActionError("No se pudo guardar la decisión. Intenta nuevamente.");
        }
      } catch {
        setActionError("Error de red al guardar la decisión.");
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
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/recordings/${selected.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await loadList();
      } else {
        setActionError("No se pudo mover la grabación a la papelera.");
      }
    } catch {
      setActionError("Error de red al mover a la papelera.");
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    if (!selected || saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/recordings/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restore: true }),
      });
      if (res.ok) {
        await loadList();
      } else {
        setActionError("No se pudo restaurar la grabación.");
      }
    } catch {
      setActionError("Error de red al restaurar la grabación.");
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

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const totalSec =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : (selected?.raw_mi_ms ?? 0) / 1000;
    if (totalSec > 0) {
      el.currentTime = clamped * totalSec;
      setProgress(clamped);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    seekToRatio((e.clientX - rect.left) / rect.width);
  };

  const handleSeekKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      seekToRatio(progress + 0.1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekToRatio(progress - 0.1);
    }
  };

  return (
    <section className="screen">
      <header className="page-head">
        <div>
          <h1 className="admin-title">Revisar</h1>
          <p>Escucha cada grabación, corrige el texto si hace falta y decide.</p>
        </div>
        <div className="review-toolbar">
          <label className="sr-only" htmlFor="rev-filter">
            Mostrar
          </label>
          <select
            id="rev-filter"
            className="input-ctrl"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {FILTERS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      {loading && <p className="small-copy">Cargando…</p>}
      {errorMsg && (
        <div className="notice notice-danger">
          <p>{errorMsg}</p>
          <button type="button" className="btn-secondary btn-compact mt-3" onClick={() => void loadList()}>
            Reintentar
          </button>
        </div>
      )}

      {!loading && !errorMsg && items.length === 0 && (
        <div className="empty-state">
          <p className="title-m">Nada por aquí.</p>
          <p className="mt-2">
            {statusFilter === "verified"
              ? "No quedan grabaciones por revisar. ¡Buen trabajo!"
              : "No hay grabaciones con este filtro."}
          </p>
        </div>
      )}

      {!loading && selected && (
        <div className="review-layout">
          <div className="review-card">
            <div className="row-between">
              <div className="review-meta">
                <strong>{selected.anon_code}</strong>
                {selected.raw_mi_ms ? <span>{(selected.raw_mi_ms / 1000).toFixed(1)} s</span> : null}
                {selected.unit_id ? <span>· {unitLabel(selected.unit_id)}</span> : null}
                {statusFilter !== "verified" && (
                  <span className="badge">{STATUS_LABELS[selected.status] ?? selected.status}</span>
                )}
                {!selected.sha256_verified && <span className="badge-warn">Sin verificar</span>}
                {selected.deleted_at && <span className="badge-danger">En papelera</span>}
              </div>
              <span className="small-copy nowrap" aria-live="polite">
                {safeIdx + 1} de {items.length}
                {nextCursor ? "+" : ""}
              </span>
            </div>

            <p className="review-text-mi">{selected.text_mi}</p>

            {audioUrl ? (
              <div className="player-row">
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
                  onKeyDown={handleSeekKeyDown}
                  role="slider"
                  aria-label="Posición del audio"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress * 100)}
                  tabIndex={0}
                >
                  <div className="progress-fill" style={{ transform: `scaleX(${progress})` }} />
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  aria-label={`Velocidad ${playbackRate}×`}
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
                {selected.raw_mi_key ? "Preparando audio…" : "El audio original ya fue borrado."}
              </p>
            )}

            <label className="field-label mt-4" htmlFor="rev-mi">
              Miskito
            </label>
            <input id="rev-mi" className="input-ctrl" value={editMi} onChange={(e) => setEditMi(e.target.value)} />

            <label className="field-label mt-3" htmlFor="rev-es">
              Español
            </label>
            <input id="rev-es" className="input-ctrl" value={editEs} onChange={(e) => setEditEs(e.target.value)} />

            {actionError && (
              <p className="text-danger small-copy mt-3" role="alert">
                {actionError}
              </p>
            )}

            <div className="review-card-actions mt-4">
              <button
                type="button"
                className="btn-secondary btn-xl btn-reject"
                disabled={saving}
                onClick={() => void applyDecision("rejected")}
              >
                Rechazar
              </button>
              <button
                type="button"
                className="btn-primary btn-xl btn-approve"
                disabled={saving}
                onClick={() => void applyDecision("approved")}
              >
                Aprobar
              </button>
            </div>

            <div className="row-between mt-2">
              <button
                type="button"
                className="link-btn"
                disabled={safeIdx === 0}
                onClick={() => setSelectedIdx(Math.max(0, safeIdx - 1))}
              >
                ‹ Anterior
              </button>
              <button
                type="button"
                className="link-btn"
                disabled={safeIdx >= items.length - 1}
                onClick={() => setSelectedIdx(Math.min(items.length - 1, safeIdx + 1))}
              >
                Siguiente ›
              </button>
            </div>

            <p className="kbd-hint mt-2">
              <kbd>Espacio</kbd> escuchar · <kbd>A</kbd> aprobar · <kbd>R</kbd> rechazar · <kbd>J</kbd>/<kbd>K</kbd>{" "}
              siguiente/anterior
            </p>

            <details className="fold mt-3">
              <summary>Más opciones</summary>
              <label className="field-label mt-2" htmlFor="rev-gloss">
                Glosa literal
              </label>
              <input id="rev-gloss" className="input-ctrl" value={editGloss} onChange={(e) => setEditGloss(e.target.value)} />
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
              <input id="rev-notes" className="input-ctrl" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
              <label className="field-label mt-3" htmlFor="rev-unit">
                Filtrar por tema (unit_id)
              </label>
              <input
                id="rev-unit"
                type="text"
                className="input-ctrl"
                placeholder="Ej. animales"
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
              />
              <p className="small-copy mt-3">
                {selected.raw_mi_mime ?? "—"}
                {selected.raw_mi_bytes ? ` · ${Math.round(selected.raw_mi_bytes / 1024)} KB` : ""}
                {` · ${selected.storage_provider}`}
                {selected.sha256_verified ? " · SHA-256 ✓" : ""}
                {selected.device_info?.ua_short ? ` · ${selected.device_info.ua_short}` : ""}
                {selected.device_info?.connection ? ` (${selected.device_info.connection})` : ""}
                {selected.invite_link_label ? ` · ${selected.invite_link_label}` : ""}
              </p>
              <div className="row-actions mt-3">
                {selected.deleted_at ? (
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={saving}
                    onClick={() => void handleRestore()}
                  >
                    Restaurar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary btn-compact text-danger"
                    disabled={saving}
                    onClick={() => void handleSoftDelete()}
                  >
                    Mover a papelera
                  </button>
                )}
              </div>
            </details>
          </div>

          {items.length > 1 && (
            <aside className="review-side" aria-label="En esta lista">
              <h2 className="small-copy mb-2">En esta lista</h2>
              <ul className="mini-list">
                {items.map((rec, idx) => (
                  <li key={rec.id}>
                    <button
                      type="button"
                      className="prompt-row"
                      aria-current={idx === safeIdx ? "true" : undefined}
                      onClick={() => {
                        setSelectedIdx(idx);
                        window.scrollTo(0, 0);
                      }}
                    >
                      <span className="prompt-row-text">
                        <span className="prompt-row-mi">{rec.text_mi}</span>
                        <span className="prompt-row-es">
                          {rec.anon_code}
                          {rec.deleted_at ? " · papelera" : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {nextCursor && (
                <button
                  type="button"
                  className="btn-secondary btn-full mt-3"
                  disabled={loadingMore}
                  onClick={() => void loadMore()}
                >
                  {loadingMore ? "Cargando…" : "Cargar más"}
                </button>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
