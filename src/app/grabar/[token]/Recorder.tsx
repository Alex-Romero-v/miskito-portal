"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { STRINGS } from "@/lib/strings.es";
import { generateClientUuid } from "@/lib/uuid";
import type { PromptItem, StoredIdentity } from "./RecorderWorkspace";

const RecorderWorkspace = dynamic(() => import("./RecorderWorkspace"), {
  ssr: false,
});

interface RecorderProps {
  token: string;
  initialPrompts: PromptItem[];
  maxBytes: number;
  maxMs: number;
}

const IDENTITY_KEY_PREFIX = "vm_contrib_v1_";

export default function Recorder({
  token,
  initialPrompts,
  maxBytes,
  maxMs,
}: RecorderProps) {
  const [identity, setIdentity] = useState<StoredIdentity | null>(null);
  const [region, setRegion] = useState<string>("no_indicar");
  const [consentChecked, setConsentChecked] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);

  useEffect(() => {
    const isLite = document.documentElement.hasAttribute("data-lite");
    const reveals = document.querySelectorAll(".reveal");
    if (!isLite && "IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add("is-in");
              io.unobserve(e.target);
            }
          });
        },
        { threshold: 0.1 }
      );
      reveals.forEach((el) => io.observe(el));
    } else {
      reveals.forEach((el) => el.classList.add("is-in"));
    }

    try {
      const savedId = localStorage.getItem(IDENTITY_KEY_PREFIX + token);
      if (savedId) {
        const parsed = JSON.parse(savedId) as StoredIdentity;
        if (parsed.contributor_id && parsed.anon_code) {
          setIdentity(parsed);
        }
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [token]);

  const handleRegister = async () => {
    if (!consentChecked || registering) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setWarningMsg(
        "Sin internet. Conéctate un momento para iniciar tu sesión anónima; luego podrás grabar sin señal."
      );
      return;
    }
    setRegistering(true);
    setWarningMsg(null);
    try {
      const clientUuid = generateClientUuid();
      const res = await fetch("/api/contribute/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-uuid": clientUuid,
        },
        body: JSON.stringify({
          token,
          consent_given: true,
          dialect_region: region,
        }),
      });
      if (!res.ok) throw new Error("register_failed");
      const data = (await res.json()) as StoredIdentity;
      try {
        localStorage.setItem(IDENTITY_KEY_PREFIX + token, JSON.stringify(data));
      } catch {
        // Sin localStorage disponible
      }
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
    <div className="collab-root">
      <header className="top-bar">
        <span className="top-bar-title">{STRINGS.appName}</span>
      </header>

      <main className="page-shell">
        <section className="section-block">
          <p className="eyebrow reveal">{STRINGS.welcome.eyebrow}</p>
          <h1 className="hero-title grad reveal">{STRINGS.welcome.headline}</h1>
          <p className="lead reveal">
            {STRINGS.welcome.bodyBefore}
            <strong>{STRINGS.welcome.bodyStrong}</strong>
            {STRINGS.welcome.bodyAfter}
          </p>

          <div className="card mt-6">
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
              <p className="text-danger mt-3" role="alert">
                {warningMsg}
              </p>
            )}

            <button
              type="button"
              className="btn-primary btn-full mt-4"
              disabled={!consentChecked || registering}
              onClick={handleRegister}
            >
              {registering ? STRINGS.welcome.startingBtn : STRINGS.welcome.startBtn}
            </button>

            <details className="details-box mt-4">
              <summary>{STRINGS.welcome.howUsedSummary}</summary>
              <p className="small-copy mt-2">{STRINGS.welcome.howUsedBody}</p>
            </details>
          </div>
        </section>
      </main>
    </div>
  );
}
