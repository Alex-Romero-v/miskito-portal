"use client";

import { useEffect, useState } from "react";
import { STRINGS } from "@/lib/strings.es";
import { generateClientUuid } from "@/lib/uuid";
// Import estático (v5): el JS del grabador llega junto con la página, en paralelo,
// en vez de pedirse después de hidratar (un viaje de red menos en 3G para quien vuelve).
// Las partes que no se ven al inicio (hojas, WAV, duración WebM) siguen en carga diferida.
import RecorderWorkspace, { type PromptItem, type StoredIdentity } from "./RecorderWorkspace";

/** Esqueleto con las mismas alturas que la lista: evita saltos de diseño (CLS) mientras llega el JS. */
function WorkspaceSkeleton() {
  return (
    <div className="collab-root" aria-busy="true">
      <header className="top-bar">
        <span className="top-bar-title">{STRINGS.appName}</span>
      </header>
      <div className="cat-bar cat-bar-skeleton" aria-hidden="true" />
      <main className="page-shell">
        <p className="sr-only" role="status">
          {STRINGS.loading}
        </p>
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-line mt-3" />
        <div className="skeleton skeleton-btn mt-6" />
      </main>
    </div>
  );
}

interface RecorderProps {
  token: string;
  initialPrompts: PromptItem[];
  maxBytes: number;
  maxMs: number;
}

const IDENTITY_KEY_PREFIX = "vm_contrib_v1_";

/**
 * Se ejecuta en línea antes del primer pintado: si este teléfono ya aceptó el
 * consentimiento para este enlace, marca <html data-returning> y el CSS oculta
 * la bienvenida y muestra el esqueleto (sin destello ni salto de diseño).
 */
function returningScript(token: string): string {
  const key = JSON.stringify(IDENTITY_KEY_PREFIX + token).replace(/</g, "\\u003c");
  return `try{if(localStorage.getItem(${key}))document.documentElement.setAttribute("data-returning","1")}catch(e){}`;
}

function readIdentity(token: string): StoredIdentity | null {
  try {
    const saved = localStorage.getItem(IDENTITY_KEY_PREFIX + token);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as StoredIdentity;
    return parsed.contributor_id && parsed.anon_code ? parsed : null;
  } catch {
    return null;
  }
}

export default function Recorder({ token, initialPrompts, maxBytes, maxMs }: RecorderProps) {
  const [identity, setIdentity] = useState<StoredIdentity | null>(null);
  const [region, setRegion] = useState<string>("no_indicar");
  const [consentChecked, setConsentChecked] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);

  useEffect(() => {
    const saved = readIdentity(token);
    if (saved) {
      setIdentity(saved);
    } else {
      document.documentElement.removeAttribute("data-returning");
    }
  }, [token]);

  const handleRegister = async () => {
    if (!consentChecked || registering) return;
    if (!navigator.onLine) {
      setWarningMsg(STRINGS.welcome.offlineRegister);
      return;
    }
    setRegistering(true);
    setWarningMsg(null);
    try {
      const res = await fetch("/api/contribute/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-client-uuid": generateClientUuid() },
        body: JSON.stringify({ token, consent_given: true, dialect_region: region }),
      });
      if (!res.ok) throw new Error("register_failed");
      const data = (await res.json()) as StoredIdentity;
      try {
        localStorage.setItem(IDENTITY_KEY_PREFIX + token, JSON.stringify(data));
      } catch {
        // Sin localStorage disponible
      }
      window.scrollTo(0, 0);
      setIdentity(data);
    } catch {
      setWarningMsg(STRINGS.recorder.errorGeneric);
    } finally {
      setRegistering(false);
    }
  };

  if (identity) {
    return (
      <RecorderWorkspace
        token={token}
        initialPrompts={initialPrompts}
        maxBytes={maxBytes}
        maxMs={maxMs}
        identity={identity}
      />
    );
  }

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: returningScript(token) }} />
      <div className="returning-only">
        <WorkspaceSkeleton />
      </div>
      <div className="collab-root welcome-only">
        <header className="top-bar">
          <span className="top-bar-title">{STRINGS.appName}</span>
        </header>

        <main className="page-shell">
          <section className="screen welcome" aria-labelledby="welcome-title">
            <p className="eyebrow">{STRINGS.welcome.eyebrow}</p>
            <h1 id="welcome-title" className="hero-title grad">
              {STRINGS.welcome.headline}
            </h1>
            <p className="lead mt-4">
              {STRINGS.welcome.bodyBefore}
              <strong>{STRINGS.welcome.bodyStrong}</strong>
              {STRINGS.welcome.bodyAfter}
            </p>

            <form
              className="form-card mt-6"
              onSubmit={(e) => {
                e.preventDefault();
                void handleRegister();
              }}
            >
              <label className="field-label" htmlFor="region-select">
                {STRINGS.welcome.regionLabel}
              </label>
              <select
                id="region-select"
                className="input-ctrl"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
              >
                {STRINGS.welcome.regions.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>

              <label className="check-row mt-4">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                />
                <span>{STRINGS.welcome.consentCheck}</span>
              </label>

              {warningMsg && (
                <p className="notice notice-warn mt-3" role="alert">
                  {warningMsg}
                </p>
              )}

              <button
                type="submit"
                className="btn-primary btn-xl btn-full mt-4"
                disabled={!consentChecked || registering}
              >
                {registering ? STRINGS.welcome.startingBtn : STRINGS.welcome.startBtn}
              </button>

              <details className="details-box mt-4">
                <summary>{STRINGS.welcome.howUsedSummary}</summary>
                <p className="small-copy mt-2">{STRINGS.welcome.howUsedBody}</p>
              </details>
            </form>
          </section>
        </main>
      </div>
    </>
  );
}
