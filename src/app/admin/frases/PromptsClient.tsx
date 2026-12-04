"use client";

import { useCallback, useEffect, useState } from "react";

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
  const [onlyActive, setOnlyActive] = useState(false);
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
    if (onlyActive && !p.is_active) return false;
    if (unitFilter && p.unit_id !== unitFilter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        p.id.toLowerCase().includes(q) ||
        p.text_es.toLowerCase().includes(q) ||
        p.text_mi.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const units = Array.from(new Set(items.map((i) => i.unit_id)));

  return (
    <section className="section-block">
      <p className="eyebrow">Guion de grabación.</p>
      <h1 className="h2">Frases en miskito</h1>

      <div className="card mt-6">
        <h2 className="h3">Importar CSV o JSON</h2>
        <label className="field-label mt-3" htmlFor="prompts-file">
          Seleccionar archivo CSV o JSON
        </label>
        <input
          id="prompts-file"
          type="file"
          accept=".csv,.json,text/csv,application/json"
          className="input-ctrl"
          onChange={(e) => void handleFileChange(e)}
        />
        <textarea
          className="input-ctrl textarea-sm mt-3"
          placeholder="O pega aquí el contenido CSV o JSON…"
          value={rawContent}
          onChange={(e) => {
            setRawContent(e.target.value);
            setDryRun(null);
          }}
        />
        <div className="row-actions mt-4">
          <button
            type="button"
            className="btn-secondary"
            disabled={!rawContent.trim()}
            onClick={() => void runDryRun()}
          >
            Vista previa
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!dryRun || dryRun.errors.length > 0 || dryRun.valid === 0}
            onClick={() => void confirmImport()}
          >
            Confirmar importación
          </button>
        </div>

        {dryRun && (
          <div className="mt-4">
            <p className="small-copy">
              Filas válidas: {dryRun.valid} de {dryRun.total} · Errores: {dryRun.errors.length}
            </p>
            {dryRun.errors.map((err) => (
              <p key={err.row} className="text-danger small-copy">
                Fila {err.row}: {err.message}
              </p>
            ))}
          </div>
        )}
        {statusMsg && (
          <p className="text-ok mt-3" role="status">
            {statusMsg}
          </p>
        )}
      </div>

      <div className="filter-bar mt-6">
        <input
          type="text"
          className="input-ctrl input-sm"
          placeholder="Buscar por ID o texto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="input-ctrl input-sm"
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
        >
          <option value="">Todas las unidades</option>
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        <label className="check-row">
          <input
            type="checkbox"
            checked={onlyActive}
            onChange={(e) => setOnlyActive(e.target.checked)}
          />
          <span>Solo activas</span>
        </label>
      </div>

      <div className="table-wrap mt-4">
        <table className="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Unidad</th>
              <th>Español</th>
              <th>Miskito</th>
              <th>Tomas</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{p.unit_id}</td>
                <td>{p.text_es}</td>
                <td>{p.text_mi}</td>
                <td>
                  {p.recordings_count} / {p.target_takes}
                </td>
                <td>{p.is_active ? "Activa" : "Inactiva"}</td>
                <td>
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => void toggleActive(p)}
                  >
                    {p.is_active ? "Desactivar" : "Activar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
