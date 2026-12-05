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
  recordings_count: number;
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

  const loadPrompts = useCallback(async () => {
    const res = await fetch("/api/admin/prompts");
    if (res.ok) {
      const data = (await res.json()) as { items: PromptItemRow[] };
      setItems(data.items);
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
    }
  };

  const confirmImport = async () => {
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
    }
  };

  const toggleActive = async (row: PromptItemRow) => {
    const res = await fetch("/api/admin/prompts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...row, is_active: !row.is_active }),
    });
    if (res.ok) {
      await loadPrompts();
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
    <section className="section-block">
      <div className="row-between">
        <h1 className="admin-title">Frases</h1>
        <span className="small-copy">
          {activeCount} activas de {items.length}
        </span>
      </div>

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
          {items.length === 0 ? "Aún no hay frases. Impórtalas arriba." : "Sin resultados."}
        </p>
      ) : (
        <ul className="mini-list mt-4">
          {filtered.slice(0, visibleCount).map((p) => (
            <li
              key={p.id}
              className={`mini-row ${p.is_active ? "" : "mini-row-muted"}`}
            >
              <div className="mini-row-main">
                <strong>{p.text_mi}</strong>
                <span className="small-copy">{p.text_es}</span>
                <span className="small-copy">
                  {p.unit_id} · {p.recordings_count}/{p.target_takes} tomas
                  {p.is_active ? "" : " · inactiva"}
                </span>
              </div>
              <button
                type="button"
                className="link-btn"
                onClick={() => void toggleActive(p)}
              >
                {p.is_active ? "Desactivar" : "Activar"}
              </button>
            </li>
          ))}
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
