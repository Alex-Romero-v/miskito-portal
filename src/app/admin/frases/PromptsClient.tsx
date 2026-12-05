"use client";

import { useCallback, useEffect, useState } from "react";
import { promptMatchesQuery } from "@/lib/promptPicker";

interface PromptItemRow {
  id: string;
  unit_id: string;
  order_index: number;
  text_es: string;
  text_mi: string;
  literal_gloss: string | null;
  grammar_note: string | null;
  phonetic_hint: string | null;
  conflict_group_id: string | null;
  target_takes: number;
  is_active: boolean;
  text_version?: number;
  previous_text_mi?: string | null;
  previous_text_es?: string | null;
  text_updated_at?: string | null;
  recordings_count: number;
}

interface EditDraft {
  text_mi: string;
  text_es: string;
  unit_id: string;
  literal_gloss: string;
  grammar_note: string;
  phonetic_hint: string;
}

interface DryRunResult {
  dry_run: boolean;
  total: number;
  valid: number;
  errors: Array<{ row: number; message: string }>;
}

export default function PromptsClient() {
  const [items, setItems] = useState<PromptItemRow[]>([]);
  const [query, setQuery] = useState("");
  const [unitFilter, setUnitFilter] = useState("");
  const [visibleCount, setVisibleCount] = useState(60);
  const [importOpen, setImportOpen] = useState(false);
  const [rawContent, setRawContent] = useState("");
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado de edición en línea por fila
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadPrompts = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/prompts", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items: PromptItemRow[] };
        setItems(data.items);
      } else {
        setErrorMsg("No se pudieron cargar las frases.");
      }
    } catch {
      setErrorMsg("Error de red al cargar las frases.");
    }
  }, []);

  useEffect(() => {
    void loadPrompts();
  }, [loadPrompts]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawContent(text);
    setDryRun(null);
  };

  const runDryRun = async () => {
    setStatusMsg(null);
    setErrorMsg(null);
    const isJson = rawContent.trim().startsWith("{") || rawContent.trim().startsWith("[");
    const res = await fetch("/api/admin/prompts/import?dry_run=1", {
      method: "POST",
      headers: {
        "Content-Type": isJson ? "application/json" : "text/csv; charset=utf-8",
      },
      body: rawContent,
    });
    if (res.ok) {
      const data = (await res.json()) as DryRunResult;
      setDryRun(data);
    } else {
      setErrorMsg("No se pudo revisar el archivo. Verifica el formato CSV o JSON.");
    }
  };

  const confirmImport = async () => {
    setStatusMsg(null);
    setErrorMsg(null);
    const isJson = rawContent.trim().startsWith("{") || rawContent.trim().startsWith("[");
    const res = await fetch("/api/admin/prompts/import", {
      method: "POST",
      headers: {
        "Content-Type": isJson ? "application/json" : "text/csv; charset=utf-8",
      },
      body: rawContent,
    });
    if (res.ok) {
      const data = (await res.json()) as { imported: number };
      setStatusMsg(`Se importaron ${data.imported} frases.`);
      setImportOpen(false);
      setDryRun(null);
      setRawContent("");
      await loadPrompts();
    } else {
      setErrorMsg("No se pudo importar el archivo.");
    }
  };

  const startEdit = (row: PromptItemRow) => {
    setStatusMsg(null);
    setErrorMsg(null);
    setEditError(null);
    setEditingId(row.id);
    setDraft({
      text_mi: row.text_mi,
      text_es: row.text_es,
      unit_id: row.unit_id,
      literal_gloss: row.literal_gloss ?? "",
      grammar_note: row.grammar_note ?? "",
      phonetic_hint: row.phonetic_hint ?? "",
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
    setEditError(null);
  };

  const saveEdit = async (row: PromptItemRow) => {
    if (!draft || savingId) return;
    const textMi = draft.text_mi.trim();
    const textEs = draft.text_es.trim();
    const unitId = draft.unit_id.trim();

    if (!textMi) {
      setEditError("El texto en miskito es obligatorio.");
      return;
    }
    if (!textEs) {
      setEditError("La traducción en español es obligatoria.");
      return;
    }
    if (!unitId) {
      setEditError("El tema (unit_id) es obligatorio.");
      return;
    }

    setSavingId(row.id);
    setEditError(null);
    setStatusMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text_mi: textMi,
          text_es: textEs,
          unit_id: unitId,
          literal_gloss: draft.literal_gloss.trim() || null,
          grammar_note: draft.grammar_note.trim() || null,
          phonetic_hint: draft.phonetic_hint.trim() || null,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          details?: string[];
        };
        setEditError(
          errData.details?.[0] ?? "No se pudieron guardar los cambios."
        );
        return;
      }

      const data = (await res.json()) as {
        text_version_changed?: boolean;
        recordings_preserved?: number;
      };

      setEditingId(null);
      setDraft(null);
      await loadPrompts();

      if (data.text_version_changed && (data.recordings_preserved ?? 0) > 0) {
        setStatusMsg(
          `Frase guardada ✓ Se conservaron ${data.recordings_preserved} grabaciones y el texto anterior para la exportación.`
        );
      } else {
        setStatusMsg("Frase guardada ✓");
      }
    } catch {
      setEditError("Error de red al guardar los cambios.");
    } finally {
      setSavingId(null);
    }
  };

  const toggleActive = async (row: PromptItemRow) => {
    if (savingId) return;
    if (
      row.is_active &&
      !window.confirm(
        `¿Desactivar la frase «${row.text_mi}»? Dejará de mostrarse a los colaboradores, pero sus grabaciones se conservan.`
      )
    ) {
      return;
    }

    setSavingId(row.id);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !row.is_active }),
      });
      if (res.ok) {
        await loadPrompts();
        setStatusMsg(row.is_active ? "Frase desactivada." : "Frase activada.");
      } else {
        setErrorMsg("No se pudo cambiar el estado de la frase.");
      }
    } catch {
      setErrorMsg("Error de red al actualizar la frase.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (row: PromptItemRow) => {
    if (savingId) return;
    const hasRecordings = row.recordings_count > 0;
    const confirmMsg = hasRecordings
      ? `Esta frase ya tiene ${row.recordings_count} grabación(es), así que no se borrará: solo se desactivará. ¿Continuar?`
      : `¿Eliminar permanentemente la frase «${row.text_mi}»? Esta acción no se puede deshacer.`;

    if (!window.confirm(confirmMsg)) return;

    setSavingId(row.id);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          action?: "deleted" | "deactivated";
          recordings_count?: number;
        };
        if (editingId === row.id) cancelEdit();
        await loadPrompts();
        if (data.action === "deactivated") {
          setStatusMsg(
            `La frase tiene ${data.recordings_count ?? row.recordings_count} grabaciones; se desactivó sin borrarla.`
          );
        } else {
          setStatusMsg("Frase eliminada.");
        }
      } else {
        setErrorMsg("No se pudo eliminar la frase.");
      }
    } catch {
      setErrorMsg("Error de red al eliminar la frase.");
    } finally {
      setSavingId(null);
    }
  };

  const filtered = items.filter((p) => {
    if (unitFilter && p.unit_id !== unitFilter) return false;
    if (!query.trim()) return true;
    return (
      p.id.toLowerCase().includes(query.trim().toLowerCase()) ||
      promptMatchesQuery(p, query)
    );
  });

  const units = Array.from(new Set(items.map((i) => i.unit_id)));
  const activeCount = items.filter((i) => i.is_active).length;

  return (
    <section className="screen">
      <header className="page-head">
        <div>
          <h1 className="admin-title">Frases</h1>
          <p>
            {activeCount} activas de {items.length}. Toca «Editar» para corregir una frase.
          </p>
        </div>
      </header>

      <details
        className="fold mt-3"
        open={importOpen}
        onToggle={(e) => setImportOpen(e.currentTarget.open)}
      >
        <summary>Importar CSV o JSON</summary>
        <p className="small-copy mt-1">
          Columnas: id, unit_id, order_index, text_es, text_mi (y opcionales). Si el id ya existe, se actualiza.
        </p>
        <input
          id="prompts-file"
          type="file"
          aria-label="Archivo CSV o JSON"
          accept=".csv,.json,text/csv,application/json"
          className="input-ctrl mt-3"
          onChange={(e) => void handleFileChange(e)}
        />
        <textarea
          className="input-ctrl textarea-sm mt-3"
          placeholder="O pega aquí el contenido…"
          value={rawContent}
          onChange={(e) => {
            setRawContent(e.target.value);
            setDryRun(null);
          }}
        />
        <div className="review-card-actions mt-3">
          <button
            type="button"
            className="btn-secondary"
            disabled={!rawContent.trim()}
            onClick={() => void runDryRun()}
          >
            Revisar
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!dryRun || dryRun.errors.length > 0 || dryRun.valid === 0}
            onClick={() => void confirmImport()}
          >
            Importar
          </button>
        </div>

        {dryRun && (
          <div className="mt-3">
            <p className="small-copy">
              Válidas: {dryRun.valid} de {dryRun.total} · Errores: {dryRun.errors.length}
            </p>
            {dryRun.errors.map((err) => (
              <p key={err.row} className="text-danger small-copy">
                Fila {err.row}: {err.message}
              </p>
            ))}
          </div>
        )}
      </details>

      {statusMsg && (
        <p className="text-ok mt-3" role="status">
          {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p className="text-danger mt-3" role="alert">
          {errorMsg}
        </p>
      )}

      <div className="picker-filters mt-4">
        <input
          type="search"
          className="input-ctrl"
          aria-label="Buscar frase"
          placeholder="Buscar"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleCount(60);
          }}
        />
        {units.length > 1 && (
          <select
            className="input-ctrl"
            aria-label="Tema"
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setVisibleCount(60);
            }}
          >
            <option value="">Todos los temas</option>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="small-copy mt-4">
          {items.length === 0
            ? "Aún no hay frases. Impórtalas con «Importar CSV o JSON» arriba."
            : "No hay frases con esa búsqueda."}
        </p>
      ) : (
        <ul className="mini-list mt-4">
          {filtered.slice(0, visibleCount).map((p) => {
            const isEditing = editingId === p.id && draft !== null;
            const isBusy = savingId === p.id;
            const textChangedInDraft =
              isEditing &&
              (draft.text_mi.trim() !== p.text_mi ||
                draft.text_es.trim() !== p.text_es);

            return (
              <li
                key={p.id}
                className={`mini-row ${p.is_active ? "" : "mini-row-muted"} ${isEditing ? "mini-row-editing" : ""}`}
              >
                {isEditing ? (
                  <div className="prompt-edit-form">
                    <div className="row-between">
                      <strong className="small-copy">Editar · {p.id}</strong>
                      <span className="small-copy">
                        {p.recordings_count}/{p.target_takes} tomas
                      </span>
                    </div>

                    <label className="field-label mt-2" htmlFor={`edit-mi-${p.id}`}>
                      Miskito
                    </label>
                    <input
                      id={`edit-mi-${p.id}`}
                      className="input-ctrl"
                      maxLength={300}
                      required
                      value={draft.text_mi}
                      onChange={(e) =>
                        setDraft({ ...draft, text_mi: e.target.value })
                      }
                    />

                    <label className="field-label mt-2" htmlFor={`edit-es-${p.id}`}>
                      Español
                    </label>
                    <input
                      id={`edit-es-${p.id}`}
                      className="input-ctrl"
                      maxLength={300}
                      required
                      value={draft.text_es}
                      onChange={(e) =>
                        setDraft({ ...draft, text_es: e.target.value })
                      }
                    />

                    <label className="field-label mt-2" htmlFor={`edit-unit-${p.id}`}>
                      Tema (unit_id)
                    </label>
                    <input
                      id={`edit-unit-${p.id}`}
                      className="input-ctrl"
                      maxLength={80}
                      required
                      value={draft.unit_id}
                      onChange={(e) =>
                        setDraft({ ...draft, unit_id: e.target.value })
                      }
                    />

                    <label className="field-label mt-2" htmlFor={`edit-gloss-${p.id}`}>
                      Glosa literal (opcional)
                    </label>
                    <input
                      id={`edit-gloss-${p.id}`}
                      className="input-ctrl"
                      maxLength={400}
                      value={draft.literal_gloss}
                      onChange={(e) =>
                        setDraft({ ...draft, literal_gloss: e.target.value })
                      }
                    />

                    <label className="field-label mt-2" htmlFor={`edit-grammar-${p.id}`}>
                      Nota gramatical (opcional)
                    </label>
                    <input
                      id={`edit-grammar-${p.id}`}
                      className="input-ctrl"
                      maxLength={600}
                      value={draft.grammar_note}
                      onChange={(e) =>
                        setDraft({ ...draft, grammar_note: e.target.value })
                      }
                    />

                    <label className="field-label mt-2" htmlFor={`edit-phonetic-${p.id}`}>
                      Guía fonética (opcional)
                    </label>
                    <input
                      id={`edit-phonetic-${p.id}`}
                      className="input-ctrl"
                      maxLength={200}
                      value={draft.phonetic_hint}
                      onChange={(e) =>
                        setDraft({ ...draft, phonetic_hint: e.target.value })
                      }
                    />

                    {p.recordings_count > 0 && textChangedInDraft && (
                      <p className="small-copy mt-2">
                        Ya tiene {p.recordings_count} grabación(es): se conservarán y se guardará el texto anterior para la exportación.
                      </p>
                    )}

                    {editError && (
                      <p className="text-danger small-copy mt-2" role="alert">
                        {editError}
                      </p>
                    )}

                    <div className="review-card-actions mt-3">
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={isBusy}
                        onClick={cancelEdit}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={isBusy}
                        onClick={() => void saveEdit(p)}
                      >
                        {isBusy ? "Guardando…" : "Guardar"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mini-row-main">
                      <strong>{p.text_mi}</strong>
                      <span className="small-copy">{p.text_es}</span>
                      <span className="small-copy">
                        {p.unit_id} · {p.recordings_count}/{p.target_takes} tomas
                        {p.is_active ? "" : " · inactiva"}
                        {(p.text_version ?? 1) > 1 ? ` · v${p.text_version}` : ""}
                      </span>
                      {(p.literal_gloss || p.grammar_note) && (
                        <span className="small-copy">
                          {[p.literal_gloss, p.grammar_note]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </div>
                    <div className="mini-row-actions">
                      <button
                        type="button"
                        className="link-btn"
                        disabled={isBusy}
                        onClick={() => startEdit(p)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        disabled={isBusy}
                        onClick={() => void toggleActive(p)}
                      >
                        {p.is_active ? "Desactivar" : "Activar"}
                      </button>
                      <button
                        type="button"
                        className="link-btn text-danger"
                        disabled={isBusy}
                        onClick={() => void handleDelete(p)}
                      >
                        Eliminar
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {filtered.length > visibleCount && (
        <button
          type="button"
          className="btn-secondary btn-full mt-4"
          onClick={() => setVisibleCount((n) => n + 60)}
        >
          Ver más ({filtered.length - visibleCount})
        </button>
      )}
    </section>
  );
}
