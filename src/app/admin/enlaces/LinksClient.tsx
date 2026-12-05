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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const copyText = async (url: string, id: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } catch {
      window.prompt("Copia el enlace:", url);
    }
  };

  const copyLink = async (token: string, id: string) => {
    const url = `${window.location.origin}/grabar/${token}`;
    await copyText(url, id);
  };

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
    if (!label.trim() || creating) return;
    setErrorMsg(null);
    setCreating(true);

    try {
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
      } else {
        setErrorMsg("No se pudo crear el enlace. Revisa los datos.");
      }
    } catch {
      setErrorMsg("Error de red al crear el enlace.");
    } finally {
      setCreating(false);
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
    } else {
      setErrorMsg("No se pudo revocar el enlace.");
    }
  };

  return (
    <section className="screen">
      <header className="page-head">
        <div>
          <h1 className="admin-title">Enlaces</h1>
          <p>Comparte un enlace para que la gente grabe sin crear cuenta.</p>
        </div>
      </header>

      <form className="panel" onSubmit={(e) => void handleCreate(e)}>
        <label className="field-label" htmlFor="link-label">
          Nombre del enlace
        </label>
        <div className="row-actions">
          <input
            id="link-label"
            className="input-ctrl flex-1"
            required
            maxLength={120}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ej. Taller comunitario"
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={!label.trim() || creating}
          >
            {creating ? "Creando…" : "Crear"}
          </button>
        </div>

        <details className="fold mt-2">
          <summary>Límites (opcional)</summary>
          <div className="form-row-2 mt-2">
            <div>
              <label className="field-label" htmlFor="link-exp">
                Vence el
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
                Máx. personas
              </label>
              <input
                id="link-max-c"
                type="number"
                min={1}
                inputMode="numeric"
                className="input-ctrl"
                placeholder="Sin límite"
                value={maxContributors}
                onChange={(e) => setMaxContributors(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="link-max-r">
                Máx. grabaciones
              </label>
              <input
                id="link-max-r"
                type="number"
                min={1}
                inputMode="numeric"
                className="input-ctrl"
                placeholder="Sin límite"
                value={maxRecordings}
                onChange={(e) => setMaxRecordings(e.target.value)}
              />
            </div>
          </div>
        </details>

        {errorMsg && (
          <p className="text-danger small-copy mt-2" role="alert">
            {errorMsg}
          </p>
        )}
      </form>

      {createdUrl && (
        <div className="card mt-4">
          <p className="small-copy">Enlace listo:</p>
          <input
            type="text"
            readOnly
            aria-label="Enlace creado"
            className="input-ctrl mt-2"
            value={createdUrl}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            className="btn-primary btn-full mt-2"
            onClick={() => void copyText(createdUrl, "created")}
          >
            {copiedId === "created" ? "Copiado ✓" : "Copiar enlace"}
          </button>
          {qrSvg && (
            <details className="fold mt-2">
              <summary>Ver código QR</summary>
              <div className="mt-2" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            </details>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="empty-state mt-6">
          <p>Aún no hay enlaces. Crea el primero con un nombre que te ayude a reconocerlo.</p>
        </div>
      ) : (
        <ul className="mini-list mt-6">
          {items.map((l) => {
            const expired = l.expires_at
              ? new Date(l.expires_at).getTime() <= Date.now()
              : false;
            const usable = l.is_active && !expired;
            const stateLabel = !l.is_active
              ? "Revocado"
              : expired
                ? "Vencido"
                : "Activo";
            return (
              <li key={l.id} className={`mini-row ${usable ? "" : "mini-row-muted"}`}>
                <div className="mini-row-main">
                  <strong>{l.label}</strong>
                  <span className="small-copy">
                    {stateLabel} · {l.contributors_count}
                    {l.max_contributors ? `/${l.max_contributors}` : ""} personas ·{" "}
                    {l.recordings_count}
                    {l.max_recordings ? `/${l.max_recordings}` : ""} grabaciones
                  </span>
                </div>
                {usable && (
                  <div className="stack-2">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => void copyLink(l.token, l.id)}
                    >
                      {copiedId === l.id ? "Copiado ✓" : "Copiar"}
                    </button>
                    <button
                      type="button"
                      className="link-btn text-danger"
                      onClick={() => void handleRevoke(l.id)}
                    >
                      Revocar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
