"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { STRINGS } from "@/lib/strings.es";
import type { QueuedRecording, SentRecordSummary } from "@/lib/offlineQueue";

export interface PromptItem {
  id: string;
  unit_id: string;
  order_index: number;
  text_es: string;
  text_mi: string;
  phonetic_hint: string | null;
}

interface RecorderProps {
  token: string;
  initialPrompts: PromptItem[];
  maxBytes: number;
  maxMs: number;
}

type Step = "welcome" | "record" | "review" | "thanks" | "free_form";

interface StoredIdentity {
  contributor_id: string;
  anon_code: string;
}

const IDENTITY_KEY_PREFIX = "vm_contrib_v1_";
const PROMPTS_CACHE_KEY_PREFIX = "vm_prompts_v1_";

function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return null;
}

function formatSeconds(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function Recorder({
  token,
  initialPrompts,
  maxBytes,
  maxMs,
}: RecorderProps) {
  const [step, setStep] = useState<Step>("welcome");
  const [mode, setMode] = useState<"guided" | "community_submission">("guided");
  const [identity, setIdentity] = useState<StoredIdentity | null>(null);
  const [region, setRegion] = useState<string>("no_indicar");
  const [consentChecked, setConsentChecked] = useState(false);
  const [registering, setRegistering] = useState(false);

  const [promptsList, setPromptsList] = useState<PromptItem[]>(initialPrompts);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [localAttempts, setLocalAttempts] = useState(0);

  // Aporte libre
  const [freeEs, setFreeEs] = useState("");
  const [freeMi, setFreeMi] = useState("");

  // Grabación
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [clipped, setClipped] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedMs, setRecordedMs] = useState(0);
  const [recordedMime, setRecordedMime] = useState("audio/webm");
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [statusLive, setStatusLive] = useState("");

  // Reproductor
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Cola offline
  const [queue, setQueue] = useState<QueuedRecording[]>([]);
  const [sentHistory, setSentHistory] = useState<SentRecordSummary[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncTotal, setSyncTotal] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);
  const maxPeakRef = useRef<number>(0);

  const currentPrompt = promptsList[currentIdx] ?? null;

  const refreshQueueState = useCallback(async () => {
    const { getQueue, getSentHistory } = await import("@/lib/offlineQueue");
    const [q, s] = await Promise.all([getQueue(), getSentHistory()]);
    setQueue(q);
    setSentHistory(s);
  }, []);

  const syncQueue = useCallback(
    async (force = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const { getQueue, processQueueSerial } = await import("@/lib/offlineQueue");
      const current = await getQueue();
      if (current.length === 0) return;
      setIsSyncing(true);
      setSyncTotal(current.length);
      try {
        await processQueueSerial({
          force,
          onProgress: () => {
            void refreshQueueState();
          },
        });
      } finally {
        await refreshQueueState();
        setIsSyncing(false);
      }
    },
    [refreshQueueState]
  );

  // Inicialización: SW, persistencia de almacenamiento, identidad local, caché de frases
  useEffect(() => {
    setIsOnline(navigator.onLine);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    if (navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {});
    }
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then(({ usage, quota }) => {
          if (usage && quota && usage / quota > 0.85) {
            setStorageWarning(true);
          }
        })
        .catch(() => {});
    }

    // IntersectionObserver ligero para .reveal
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

    // Cargar identidad y caché de frases
    void (async () => {
      try {
        const savedId = localStorage.getItem(IDENTITY_KEY_PREFIX + token);
        if (savedId) {
          const parsed = JSON.parse(savedId) as StoredIdentity;
          if (parsed.contributor_id && parsed.anon_code) {
            setIdentity(parsed);
            setStep("record");
          }
        }
      } catch {
        // Ignorar errores de almacenamiento
      }

      const { get: idbGet, set: idbSet } = await import("idb-keyval");
      if (initialPrompts.length > 0) {
        await idbSet(PROMPTS_CACHE_KEY_PREFIX + token, initialPrompts).catch(() => {});
      } else {
        const cached = await idbGet<PromptItem[]>(PROMPTS_CACHE_KEY_PREFIX + token).catch(
          () => undefined
        );
        if (cached && cached.length > 0) {
          setPromptsList(cached);
        }
      }

      await refreshQueueState();
      void syncQueue(false);
    })();

    const onOnline = () => {
      setIsOnline(true);
      void syncQueue(true);
    };
    const onOffline = () => setIsOnline(false);
    const onVis = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void syncQueue(false);
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [initialPrompts, refreshQueueState, syncQueue, token]);

  // Avisar antes de cerrar si hay pendientes
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.length > 0) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [queue.length]);

  const cleanupRecordingResources = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [cleanupRecordingResources, recordedUrl]);

  const handleRegister = async () => {
    if (!consentChecked || registering) return;
    setRegistering(true);
    setWarningMsg(null);
    try {
      const clientUuid = crypto.randomUUID();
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
      setIdentity(data);
      try {
        localStorage.setItem(IDENTITY_KEY_PREFIX + token, JSON.stringify(data));
      } catch {
        // Sin localStorage disponible
      }
      setStep("record");
    } catch {
      setWarningMsg(STRINGS.recorder.errorGeneric);
    } finally {
      setRegistering(false);
    }
  };

  const stopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
    setIsRecording(false);
    cleanupRecordingResources();
  }, [cleanupRecordingResources]);

  const startRecording = async () => {
    setWarningMsg(null);
    setMicDenied(false);
    setClipped(false);
    maxPeakRef.current = 0;

    const mime = pickRecorderMime();
    if (!mime || !navigator.mediaDevices?.getUserMedia) {
      setMicDenied(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      // Medidor de nivel a <= 15 fps
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        let lastFrame = 0;

        const tick = (ts: number) => {
          if (ts - lastFrame >= 66) {
            lastFrame = ts;
            analyser.getByteTimeDomainData(dataArray);
            let peak = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const v = Math.abs((dataArray[i]! - 128) / 128);
              if (v > peak) peak = v;
            }
            if (peak > maxPeakRef.current) maxPeakRef.current = peak;
            setLevel(peak);
            if (peak >= 0.96) setClipped(true);
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }

      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        audioBitsPerSecond: 48000,
      });
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const durationMs = Math.min(maxMs, Math.max(100, Date.now() - startTimeRef.current));
        const rawBlob = new Blob(chunksRef.current, { type: mime });
        const { ensureWebmDuration } = await import("@/lib/webmDuration");
        const fixedBlob = await ensureWebmDuration(rawBlob, durationMs);
        const baseMime = mime.split(";")[0] || "audio/webm";

        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        const url = URL.createObjectURL(fixedBlob);
        setRecordedBlob(fixedBlob);
        setRecordedUrl(url);
        setRecordedMs(durationMs);
        setRecordedMime(baseMime);
        setPlayProgress(0);
        setIsPlaying(false);

        if (durationMs < 600) {
          setWarningMsg(STRINGS.recorder.tooShort);
        } else if (maxPeakRef.current >= 0.96) {
          setWarningMsg(STRINGS.recorder.tooLoud);
        } else if (fixedBlob.size > maxBytes) {
          setWarningMsg("El audio supera el tamaño máximo. Intenta grabarlo más corto.");
        }

        setStep("review");
        setStatusLive("Grabación lista para escuchar.");
      };

      startTimeRef.current = Date.now();
      setElapsedMs(0);
      setIsRecording(true);
      setStatusLive("Grabando audio en miskito.");
      recorder.start(250);

      timerRef.current = setInterval(() => {
        const ms = Date.now() - startTimeRef.current;
        setElapsedMs(ms);
        if (ms >= 15_000) {
          stopRecording();
        }
      }, 150);
    } catch {
      setMicDenied(true);
      cleanupRecordingResources();
    }
  };

  const handleFileFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > maxBytes) {
      setWarningMsg("El archivo es demasiado grande (máximo 750 KB).");
      return;
    }
    const baseMime = (file.type || "audio/webm").split(";")[0]!;
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    const url = URL.createObjectURL(file);
    setRecordedBlob(file);
    setRecordedUrl(url);
    setRecordedMs(5000);
    setRecordedMime(baseMime);
    setWarningMsg(null);
    setStep("review");
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play();
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleRetry = () => {
    setLocalAttempts((n) => n + 1);
    setWarningMsg(null);
    setStep("record");
  };

  const handleSkip = () => {
    setLocalAttempts(0);
    setWarningMsg(null);
    if (currentIdx + 1 < promptsList.length) {
      setCurrentIdx((i) => i + 1);
      setStep("record");
    } else {
      setStep("thanks");
    }
  };

  const handleSend = async () => {
    if (!identity || !recordedBlob) return;
    if (recordedMs < 600) {
      setWarningMsg(STRINGS.recorder.tooShort);
      return;
    }
    if (recordedBlob.size > maxBytes) {
      setWarningMsg("El audio supera los 750 KB.");
      return;
    }

    const textEs = mode === "guided" ? currentPrompt?.text_es ?? "" : freeEs.trim();
    const textMi = mode === "guided" ? currentPrompt?.text_mi ?? "" : freeMi.trim();
    const promptId = mode === "guided" ? currentPrompt?.id ?? null : null;

    const { enqueueRecording } = await import("@/lib/offlineQueue");
    await enqueueRecording({
      client_uuid: crypto.randomUUID(),
      token,
      contributor_id: identity.contributor_id,
      prompt_id: promptId,
      source_type: mode,
      text_es: textEs,
      text_mi: textMi,
      blob: recordedBlob,
      mime: recordedMime,
      bytes: recordedBlob.size,
      ms: recordedMs,
      created_at: Date.now(),
    });

    await refreshQueueState();
    setStatusLive(
      navigator.onLine ? STRINGS.recorder.savedOnPhone : STRINGS.recorder.offlineNotice
    );
    setLocalAttempts(0);
    setWarningMsg(null);
    setRecordedBlob(null);

    if (mode === "community_submission") {
      setFreeEs("");
      setFreeMi("");
      setMode("guided");
      setStep(promptsList.length > 0 ? "record" : "thanks");
    } else if (currentIdx + 1 < promptsList.length) {
      setCurrentIdx((i) => i + 1);
      setStep("record");
    } else {
      setStep("thanks");
    }

    if (navigator.onLine) {
      void syncQueue(false);
    }
  };

  const pendingCount = queue.length;
  const failedCount = queue.filter((q) => q.attempts > 0).length;
  const progressRatio =
    promptsList.length > 0 ? Math.min(1, (currentIdx + 1) / promptsList.length) : 1;

  return (
    <div className="collab-root">
      <header className="top-bar">
        <span className="top-bar-title">{STRINGS.appName}</span>
        {identity && (
          <button
            type="button"
            className="pill-badge"
            onClick={() => setSheetOpen(true)}
            aria-label="Ver estado de envíos"
          >
            {identity.anon_code}
            {pendingCount > 0 ? ` · ${pendingCount}` : ""}
          </button>
        )}
      </header>

      <main className="page-shell">
        <div className="sr-only" aria-live="polite">
          {statusLive}
        </div>

        {storageWarning && (
          <div className="banner-warn" role="status">
            {STRINGS.recorder.storageLow}
          </div>
        )}

        {step === "welcome" && (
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
        )}

        {step === "free_form" && (
          <section className="section-block">
            <p className="eyebrow">{STRINGS.recorder.freeModeTab}.</p>
            <div className="card mt-4">
              <label className="field-label" htmlFor="free-es">
                {STRINGS.recorder.freeEsLabel}
              </label>
              <input
                id="free-es"
                className="input-ctrl"
                maxLength={200}
                value={freeEs}
                onChange={(e) => setFreeEs(e.target.value)}
                placeholder="Ej. Buenos días"
              />

              <label className="field-label mt-4" htmlFor="free-mi">
                {STRINGS.recorder.freeMiLabel}
              </label>
              <input
                id="free-mi"
                className="input-ctrl"
                maxLength={200}
                value={freeMi}
                onChange={(e) => setFreeMi(e.target.value)}
                placeholder="Escribe la frase en miskito"
              />

              <div className="row-actions mt-4">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setMode("guided");
                    setStep("record");
                  }}
                >
                  Volver
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!freeEs.trim() || !freeMi.trim()}
                  onClick={() => {
                    setMode("community_submission");
                    setStep("record");
                  }}
                >
                  {STRINGS.recorder.freeContinueBtn}
                </button>
              </div>
            </div>
          </section>
        )}

        {step === "record" && (
          <section className="section-block">
            {mode === "guided" && !currentPrompt ? (
              <div className="card">
                <h2 className="h2">{STRINGS.recorder.emptyTitle}</h2>
                <p className="lead mt-2">{STRINGS.recorder.emptyBody}</p>
                <button
                  type="button"
                  className="btn-primary mt-4"
                  onClick={() => setStep("free_form")}
                >
                  {STRINGS.recorder.freeModeTab}
                </button>
              </div>
            ) : (
              <>
                {mode === "guided" && (
                  <div className="progress-head">
                    <span className="small-copy">
                      {STRINGS.recorder.counter(currentIdx + 1, promptsList.length)}
                    </span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setStep("free_form")}
                    >
                      + {STRINGS.recorder.freeModeTab}
                    </button>
                  </div>
                )}

                {mode === "guided" && (
                  <div className="progress-track" aria-hidden="true">
                    <div
                      className="progress-fill"
                      style={{ transform: `scaleX(${progressRatio})` }}
                    />
                  </div>
                )}

                <div className="card mt-4">
                  <p className="prompt-es">
                    {mode === "guided" ? currentPrompt?.text_es : freeEs}
                  </p>
                  <h2 className="prompt-mi mt-2">
                    {mode === "guided" ? currentPrompt?.text_mi : freeMi}
                  </h2>
                  {mode === "guided" && currentPrompt?.phonetic_hint && (
                    <p className="small-copy mt-2">{currentPrompt.phonetic_hint}</p>
                  )}
                </div>

                {micDenied ? (
                  <div className="card mt-4">
                    <p className="text-danger">{STRINGS.recorder.micDeniedTitle}</p>
                    <p className="small-copy mt-2">{STRINGS.recorder.micDeniedBody}</p>
                    <label className="btn-secondary btn-full mt-4" htmlFor="audio-file-input">
                      {STRINGS.recorder.uploadFallbackLabel}
                    </label>
                    <input
                      id="audio-file-input"
                      type="file"
                      accept="audio/*"
                      capture="user"
                      className="sr-only"
                      onChange={handleFileFallback}
                    />
                  </div>
                ) : (
                  <div className="recorder-stage mt-6">
                    <div className="meter-wrap" aria-hidden="true">
                      <div
                        className={`meter-bar ${
                          clipped ? "meter-red" : level > 0.7 ? "meter-amber" : "meter-green"
                        }`}
                        style={{ transform: `scaleY(${Math.max(0.08, Math.min(1, level))})` }}
                      />
                    </div>

                    <button
                      type="button"
                      className={`rec-btn ${isRecording ? "rec-btn-active" : ""}`}
                      onClick={isRecording ? stopRecording : startRecording}
                      aria-label={
                        isRecording ? STRINGS.recorder.stopBtn : STRINGS.recorder.recordBtn
                      }
                    >
                      {isRecording ? (
                        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
                          <rect x="6" y="6" width="16" height="16" rx="3" fill="#ffffff" />
                        </svg>
                      ) : (
                        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                          <rect x="12" y="5" width="8" height="14" rx="4" fill="#ffffff" />
                          <path
                            d="M8 16a8 8 0 0 0 16 0"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                          <path
                            d="M16 24v4M12 28h8"
                            stroke="#ffffff"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                        </svg>
                      )}
                    </button>

                    <p className="timer-text mt-3">
                      {formatSeconds(elapsedMs)} / 0:15
                    </p>
                    <p className="small-copy mt-1">{STRINGS.recorder.hint}</p>

                    {localAttempts >= 5 && mode === "guided" && (
                      <div className="mt-4">
                        <p className="small-copy">{STRINGS.recorder.skipHint}</p>
                        <button
                          type="button"
                          className="btn-secondary mt-2"
                          onClick={handleSkip}
                        >
                          {STRINGS.recorder.skipBtn}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {step === "review" && (
          <section className="section-block">
            <div className="card">
              <p className="prompt-es">
                {mode === "guided" ? currentPrompt?.text_es : freeEs}
              </p>
              <h2 className="prompt-mi mt-2">
                {mode === "guided" ? currentPrompt?.text_mi : freeMi}
              </h2>

              {recordedUrl && (
                <div className="player-row mt-6">
                  <audio
                    ref={audioRef}
                    src={recordedUrl}
                    preload="metadata"
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      const dur =
                        Number.isFinite(el.duration) && el.duration > 0
                          ? el.duration
                          : recordedMs / 1000;
                      setPlayProgress(dur > 0 ? Math.min(1, el.currentTime / dur) : 0);
                    }}
                    onEnded={() => {
                      setIsPlaying(false);
                      setPlayProgress(1);
                    }}
                  />
                  <button
                    type="button"
                    className="play-circle"
                    onClick={togglePlayback}
                    aria-label={isPlaying ? "Pausar" : "Reproducir"}
                  >
                    {isPlaying ? "❚❚" : "▶"}
                  </button>
                  <div
                    className="progress-track flex-1"
                    role="progressbar"
                    aria-valuenow={Math.round(playProgress * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="progress-fill"
                      style={{ transform: `scaleX(${playProgress})` }}
                    />
                  </div>
                  <span className="small-copy">{formatSeconds(recordedMs)}</span>
                </div>
              )}

              {warningMsg && (
                <p className="text-warn mt-4" role="alert">
                  {warningMsg}
                </p>
              )}

              <div className="row-actions mt-6">
                <button type="button" className="btn-secondary" onClick={handleRetry}>
                  {STRINGS.recorder.retryBtn}
                </button>
                <button type="button" className="btn-primary" onClick={handleSend}>
                  {STRINGS.recorder.sendBtn}
                </button>
              </div>
            </div>
          </section>
        )}

        {step === "thanks" && (
          <section className="section-block">
            <p className="eyebrow">{STRINGS.thanks.eyebrow}</p>
            <h1 className="hero-title grad">{STRINGS.thanks.headline}</h1>
            <p className="lead mt-4">{STRINGS.thanks.body}</p>
            <p className="small-copy mt-2">{STRINGS.recorder.progressEncouragement}</p>

            {pendingCount > 0 && (
              <div className="banner-warn mt-4" role="alert">
                {STRINGS.thanks.pendingWarn(pendingCount)}
              </div>
            )}

            <div className="row-actions mt-6">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setStep("free_form")}
              >
                {STRINGS.recorder.freeModeTab}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSheetOpen(true)}
              >
                {STRINGS.queueSheet.title}
              </button>
            </div>
          </section>
        )}
      </main>

      {pendingCount > 0 && (
        <div className="floating-pill" role="status" aria-live="polite">
          <button
            type="button"
            className="floating-pill-btn"
            onClick={() => setSheetOpen(true)}
          >
            <span>
              {isSyncing
                ? STRINGS.recorder.sendingPill(
                    Math.max(1, syncTotal - pendingCount + 1),
                    Math.max(syncTotal, pendingCount)
                  )
                : isOnline
                  ? STRINGS.recorder.pendingPill(pendingCount)
                  : STRINGS.recorder.offlineNotice}
            </span>
          </button>
          {isOnline && !isSyncing && (
            <button
              type="button"
              className="link-btn"
              onClick={() => void syncQueue(true)}
            >
              {STRINGS.recorder.sendNowBtn}
            </button>
          )}
        </div>
      )}

      {sheetOpen && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={STRINGS.queueSheet.title}>
          <div className="sheet-panel">
            <div className="row-between">
              <h2 className="h3">{STRINGS.queueSheet.title}</h2>
              <button
                type="button"
                className="link-btn"
                onClick={() => setSheetOpen(false)}
              >
                {STRINGS.queueSheet.closeBtn}
              </button>
            </div>
            <div className="stats-mini mt-4">
              <div>
                <strong>{pendingCount}</strong>
                <span>{STRINGS.queueSheet.pending}</span>
              </div>
              <div>
                <strong>{sentHistory.length}</strong>
                <span>{STRINGS.queueSheet.sent}</span>
              </div>
              <div>
                <strong>{failedCount}</strong>
                <span>{STRINGS.queueSheet.failed}</span>
              </div>
            </div>
            {pendingCount > 0 && (
              <button
                type="button"
                className="btn-primary btn-full mt-4"
                disabled={!isOnline || isSyncing}
                onClick={() => void syncQueue(true)}
              >
                {STRINGS.queueSheet.retryBtn}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
