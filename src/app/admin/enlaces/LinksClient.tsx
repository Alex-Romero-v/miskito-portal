"use client";

import { useCallback, useEffect, useState } from "react";
import { generateSimpleQrSvg } from "@/lib/qr";

interface InviteLinkRow {
  id: string;
  token: string;
  label: string;
  is_active: boolean;
  expires_at: string | null;
  max_contributors: number | null;
  max_recordings: number | null;
  contributors_count: number;
  recordings_count: number;
}

export default function LinksClient() {
  const [items, setItems] = useState<InviteLinkRow[]>([]);
  const [label, setLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [maxContributors, setMaxContributors] = useState("");
  const [maxRecordings, setMaxRecordings] = useState("");
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    const res = await fetch("/api/admin/links");
    if (res.ok) {
      const data = (await res.json()) as { items: InviteLinkRow[] };
      setItems(data.items);
    }
  }, []);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;

    const res = await fetch("/api/admin/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: label.trim(),
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        max_contributors: maxContributors ? Number(maxContributors) : null,
        max_recordings: maxRecordings ? Number(maxRecordings) : null,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { item: InviteLinkRow };
      const fullUrl = `${window.location.origin}/grabar/${data.item.token}`;
      setCreatedUrl(fullUrl);
      setQrSvg(generateSimpleQrSvg(fullUrl, 160));
      setLabel("");
      setExpiresAt("");
      setMaxContributors("");
      setMaxRecordings("");
      await loadLinks();
    }
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm("¿Revocar este enlace de inmediato?")) return;
    const res = await fetch("/api/admin/links", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, is_active: false }),
    });
    if (res.ok) {
      await loadLinks();
    }
  };

  return (
    <section className="section-block">
      <p className="eyebrow">Acceso sin cuenta.</p>
      <h1 className="h2">Enlaces de invitación</h1>

      <form className="card mt-6" onSubmit={(e) => void handleCreate(e)}>
        <h2 className="h3">Crear nuevo enlace</h2>
        <label className="field-label mt-3" htmlFor="link-label">
          Etiqueta interna
        </label>
        <input
          id="link-label"
          className="input-ctrl"
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Ej. Taller comunitario"
        />

        <div className="form-row-2 mt-4">
          <div>
            <label className="field-label" htmlFor="link-exp">
              Caducidad (opcional)
            </label>
            <input
              id="link-exp"
              type="datetime-local"
              className="input-ctrl"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="link-max-c">
              Tope de colaboradores
            </label>
            <input
              id="link-max-c"
              type="number"
              min={1}
              className="input-ctrl"
              value={maxContributors}
              onChange={(e) => setMaxContributors(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="link-max-r">
              Tope de grabaciones
            </label>
            <input
              id="link-max-r"
              type="number"
              min={1}
              className="input-ctrl"
              value={maxRecordings}
              onChange={(e) => setMaxRecordings(e.target.value)}
            />
          </div>
        </div>

        <button type="submit" className="btn-primary mt-6">
          Generar enlace
        </button>

        {createdUrl && (
          <div className="card mt-6">
            <p className="small-copy">Enlace listo para compartir:</p>
            <div className="row-actions mt-2">
              <input
                type="text"
                readOnly
                className="input-ctrl flex-1"
                value={createdUrl}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void navigator.clipboard?.writeText(createdUrl)}
              >
                Copiar
              </button>
            </div>
            {qrSvg && (
              <div
                className="mt-4"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            )}
          </div>
        )}
      </form>

      <div className="card mt-6">
        <h2 className="h3">Enlaces registrados</h2>
        <div className="table-wrap mt-4">
          <table className="data-table">
            <thead>
              <tr>
                <th>Etiqueta</th>
                <th>Estado</th>
                <th>Colaboradores</th>
                <th>Grabaciones</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l) => {
                const expired =
                  l.expires_at ? new Date(l.expires_at).getTime() <= Date.now() : false;
                const stateLabel = !l.is_active
                  ? "Revocado"
                  : expired
                    ? "Expirado"
                    : "Activo";
                return (
                  <tr key={l.id}>
                    <td>{l.label}</td>
                    <td>{stateLabel}</td>
                    <td>
                      {l.contributors_count}
                      {l.max_contributors ? ` / ${l.max_contributors}` : ""}
                    </td>
                    <td>
                      {l.recordings_count}
                      {l.max_recordings ? ` / ${l.max_recordings}` : ""}
                    </td>
                    <td>
                      {l.is_active && !expired && (
                        <button
                          type="button"
                          className="btn-secondary btn-compact"
                          onClick={() => void handleRevoke(l.id)}
                        >
                          Revocar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
