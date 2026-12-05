"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STRINGS } from "@/lib/strings.es";
import {
  countDone,
  filterPrompts,
  mergeIds,
  parseStoredIds,
  pickNextPendingForUnit,
  sortPrompts,
  summarizeUnits,
  unitLabel,
  type PromptStatusFilter,
} from "@/lib/promptPicker";
import CategoryNav, { CategoryBadge } from "./CategoryNav";
import type { QueuedRecordingMeta, SentRecordSummary } from "@/lib/offlineQueue";
import type { DeviceInfo } from "@/lib/schema";
import { generateClientUuid } from "@/lib/uuid";
import type { WavRecorderHandle } from "@/lib/wavRecorder";

export interface PromptItem {
  id: string;
  unit_id: string;
  order_index: number;
  text_es: string;
  text_mi: string;
  phonetic_hint: string | null;
}

export interface StoredIdentity {
  contributor_id: string;
  anon_code: string;
}

interface RecorderWorkspaceProps {
  token: string;
  initialPrompts: PromptItem[];
  maxBytes: number;
  maxMs: number;
  identity: StoredIdentity;
}

type Step = "pick" | "record" | "review" | "thanks" | "free_form";

const PROMPTS_CACHE_KEY_PREFIX = "vm_prompts_v1_";
const DONE_CACHE_KEY_PREFIX = "vm_done_v1_";
const SKIPPED_KEY_PREFIX = "vm_skipped_v1_";
const PAGE_SIZE = 40;

function readStoredIds(key: string): string[] {
  try {
    return parseStoredIds(localStorage.getItem(key));
  } catch {
    return [];
  }
}

function writeStoredIds(key: string, ids: Iterable<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids).slice(0, 5000)));
  } catch {
    // Sin localStorage: se pierde solo la marca visual, no las grabaciones
  }
}

function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
    "audio/mpeg",
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      // Ignorar codec no soportado
    }
  }
  return "";
}

function collectDeviceInfo(
  recorderMode: "mediarecorder" | "wav_fallback" | "file_upload"
): DeviceInfo {
  if (typeof navigator === "undefined") {
    return { recorder_mode: recorderMode };
  }
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string };
  };
  const ua = nav.userAgent || "";
  const chromeMatch = ua.match(/Chrome\/(\d+)/);
  const androidMatch = ua.match(/Android\s([\d.]+)/);
  const uaShort = [
    androidMatch ? `Android ${androidMatch[1]}` : nav.platform || "Web",
    chromeMatch ? `Chrome ${chromeMatch[1]}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 100);

  return {
    platform: (nav.platform || "").slice(0, 50) || undefined,
    ua_short: uaShort || undefined,
    memory_gb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    connection: nav.connection?.effectiveType ?? null,
    recorder_mode: recorderMode,
    screen:
      typeof window !== "undefined"
        ? `${window.innerWidth}x${window.innerHeight}`
        : undefined,
  };
}

function formatSeconds(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function readAudioFileDurationMs(url: string, maxMs: number): Promise<number> {
  return new Promise((resolve) => {
    const probe = document.createElement("audio");
    const done = (ms: number) => {
      probe.removeAttribute("src");
      probe.load();
      resolve(Math.min(maxMs, Math.max(600, Math.round(ms))));
    };
    const timer = setTimeout(() => done(4000), 2500);
    probe.onloadedmetadata = () => {
      clearTimeout(timer);
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        done(probe.duration * 1000);
      } else {
        done(4000);
      }
    };
    probe.onerror = () => {
      clearTimeout(timer);
      done(4000);
    };
    probe.preload = "metadata";
    probe.src = url;
  });
}

export default function RecorderWorkspace({
  token,
  initialPrompts,
  maxBytes,
  maxMs,
  identity,
}: RecorderWorkspaceProps) {
  const [step, setStep] = useState<Step>("pick");
  const [mode, setMode] = useState<"guided" | "community_submission">("guided");

  const [promptsList, setPromptsList] = useState<PromptItem[]>(initialPrompts);
  const [currentId, setCurrentId] = useState<string | null>(null);

  // Explorar y elegir frases
  const [query, setQuery] = useState("");
  const [unitFilter, setUnitFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<PromptStatusFilter>("pending");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [serverDoneIds, setServerDoneIds] = useState<string[]>([]);
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);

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
  const [recorderModeUsed, setRecorderModeUsed] = useState<
    "mediarecorder" | "wav_fallback" | "file_upload"
  >("mediarecorder");
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const sendingRef = useRef(false);
  const [statusLive, setStatusLive] = useState("");

  // Reproductor
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Cola offline
  const [queue, setQueue] = useState<QueuedRecordingMeta[]>([]);
  const [sentHistory, setSentHistory] = useState<SentRecordSummary[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncTotal, setSyncTotal] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [catSheetOpen, setCatSheetOpen] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const wavRecorderRef = useRef<WavRecorderHandle | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);
  const maxPeakRef = useRef<number>(0);

  const sortedPrompts = useMemo(() => sortPrompts(promptsList), [promptsList]);

  const doneIds = useMemo(
    () =>
      mergeIds(
        serverDoneIds,
        sessionDoneIds,
        queue.map((q) => q.prompt_id),
        sentHistory.map((s) => s.prompt_id)
      ),
    [queue, sentHistory, serverDoneIds, sessionDoneIds]
  );
  const skippedSet = useMemo(() => new Set(skippedIds), [skippedIds]);

  const units = useMemo(
    () => summarizeUnits(sortedPrompts, doneIds),
    [doneIds, sortedPrompts]
  );
  const doneTotal = useMemo(
    () => countDone(sortedPrompts, doneIds),
    [doneIds, sortedPrompts]
  );
  const baseForCounts = useMemo(
    () => filterPrompts(sortedPrompts, { unit: unitFilter, query }, doneIds),
    [doneIds, query, sortedPrompts, unitFilter]
  );
  const visiblePrompts = useMemo(
    () =>
      statusFilter === "all"
        ? baseForCounts
        : filterPrompts(baseForCounts, { status: statusFilter }, doneIds),
    [baseForCounts, doneIds, statusFilter]
  );
  const pendingInView = useMemo(
    () => baseForCounts.filter((p) => !doneIds.has(p.id)).length,
    [baseForCounts, doneIds]
  );

  const currentPrompt =
    (currentId ? sortedPrompts.find((p) => p.id === currentId) : null) ?? null;

  const activeUnitSummary = useMemo(
    () => (unitFilter ? (units.find((u) => u.id === unitFilter) ?? null) : null),
    [unitFilter, units]
  );
  const activeTotal = activeUnitSummary
    ? activeUnitSummary.total
    : sortedPrompts.length;
  const activeDone = activeUnitSummary ? activeUnitSummary.done : doneTotal;

  /** Siguiente pendiente respetando el tema seleccionado (sin saltar en silencio a otro tema). */
  const findNext = useCallback(
    (
      fromId: string | null,
      extraDone?: string,
      extraSkipped?: string,
      targetUnit: string = unitFilter
    ) => {
      const done = extraDone ? new Set([...doneIds, extraDone]) : doneIds;
      const skipped = extraSkipped
        ? new Set([...skippedSet, extraSkipped])
        : skippedSet;
      return pickNextPendingForUnit(
        sortedPrompts,
        targetUnit,
        done,
        skipped,
        fromId
      );
    },
    [doneIds, skippedSet, sortedPrompts, unitFilter]
  );

  const checkStorageQuota = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return;
    try {
      const { usage, quota } = await navigator.storage.estimate();
      if (usage && quota && usage / quota > 0.8) {
        setStorageWarning(true);
      } else {
        setStorageWarning(false);
      }
    } catch {
      // Ignorar si el navegador no soporta estimate
    }
  }, []);

  const refreshQueueState = useCallback(async () => {
    const { getQueue, getSentHistory } = await import("@/lib/offlineQueue");
    const [q, s] = await Promise.all([getQueue(), getSentHistory()]);
    setQueue(q);
    setSentHistory(s);
    await checkStorageQuota();
  }, [checkStorageQuota]);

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

  // Inicialización: SW, persistencia de almacenamiento, caché de frases
  useEffect(() => {
    setIsOnline(navigator.onLine);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    if (navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {});
    }
    void checkStorageQuota();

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

    // Precarga de módulos diferidos: así quedan disponibles (y en caché del SW)
    // antes de que el colaborador se quede sin señal.
    void import("@/lib/webmDuration").catch(() => {});
    void import("@/lib/wavRecorder").catch(() => {});
    void import("@/lib/offlineQueue").catch(() => {});

    void (async () => {
      const { get: idbGet, set: idbSet } = await import("idb-keyval");
      if (initialPrompts.length > 0) {
        await idbSet(PROMPTS_CACHE_KEY_PREFIX + token, initialPrompts).catch(
          () => {}
        );
      } else {
        const cached = await idbGet<PromptItem[]>(
          PROMPTS_CACHE_KEY_PREFIX + token
        ).catch(() => undefined);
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
  }, [checkStorageQuota, initialPrompts, refreshQueueState, syncQueue, token]);

  // Frases ya grabadas (servidor + caché local) y saltadas
  useEffect(() => {
    setServerDoneIds(readStoredIds(DONE_CACHE_KEY_PREFIX + token));
    setSkippedIds(readStoredIds(SKIPPED_KEY_PREFIX + token));
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let active = true;
    const qs = new URLSearchParams({
      token,
      contributor_id: identity.contributor_id,
    });
    fetch(`/api/contribute/session?${qs.toString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { done_prompt_ids?: unknown } | null) => {
        if (!active || !data || !Array.isArray(data.done_prompt_ids)) return;
        const ids = data.done_prompt_ids.filter(
          (x): x is string => typeof x === "string"
        );
        setServerDoneIds(ids);
        writeStoredIds(DONE_CACHE_KEY_PREFIX + token, ids);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [identity.contributor_id, token]);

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
      if (wavRecorderRef.current) {
        wavRecorderRef.current.cancel();
        wavRecorderRef.current = null;
      }
    };
  }, [cleanupRecordingResources]);

  useEffect(() => {
    return () => {
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  const finalizeRecordedBlob = useCallback(
    async (
      rawBlob: Blob,
      durationMs: number,
      mime: string,
      usedMode: "mediarecorder" | "wav_fallback"
    ) => {
      let fixedBlob = rawBlob;
      try {
        const { ensureWebmDuration } = await import("@/lib/webmDuration");
        fixedBlob = await ensureWebmDuration(rawBlob, durationMs);
      } catch {
        // Sin el módulo (p. ej. sin conexión y sin caché): se usa el audio tal cual
      }
      const baseMime =
        (mime || fixedBlob.type || "audio/webm").split(";")[0] || "audio/webm";

      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      const url = URL.createObjectURL(fixedBlob);
      setRecordedBlob(fixedBlob);
      setRecordedUrl(url);
      setRecordedMs(durationMs);
      setRecordedMime(baseMime);
      setRecorderModeUsed(usedMode);
      setPlayProgress(0);
      setIsPlaying(false);

      if (durationMs < 600) {
        setWarningMsg(STRINGS.recorder.tooShort);
      } else if (maxPeakRef.current >= 0.96) {
        setWarningMsg(STRINGS.recorder.tooLoud);
      } else if (fixedBlob.size > maxBytes) {
        setWarningMsg(
          "El audio supera el tamaño máximo. Intenta grabarlo más corto."
        );
      }

      setStep("review");
      setStatusLive("Grabación lista para escuchar.");
    },
    [maxBytes, recordedUrl]
  );

  const stopRecording = useCallback(() => {
    const durationMs = Math.min(
      maxMs,
      Math.max(100, Date.now() - startTimeRef.current)
    );

    if (wavRecorderRef.current) {
      const wavBlob = wavRecorderRef.current.stop();
      wavRecorderRef.current = null;
      setIsRecording(false);
      cleanupRecordingResources();
      void finalizeRecordedBlob(wavBlob, durationMs, "audio/wav", "wav_fallback");
      return;
    }

    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
    setIsRecording(false);
    cleanupRecordingResources();
  }, [cleanupRecordingResources, finalizeRecordedBlob, maxMs]);

  const startRecording = async () => {
    setWarningMsg(null);
    setFlashMsg(null);
    setMicDenied(false);
    setClipped(false);
    maxPeakRef.current = 0;

    if (!navigator.mediaDevices?.getUserMedia) {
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

      const mime = pickRecorderMime();
      let startedMediaRecorder = false;

      if (mime !== null) {
        try {
          const options: MediaRecorderOptions = mime
            ? { mimeType: mime, audioBitsPerSecond: 48000 }
            : { audioBitsPerSecond: 48000 };
          const recorder = new MediaRecorder(stream, options);
          mediaRecorderRef.current = recorder;
          chunksRef.current = [];

          // Medidor de nivel a <= 15 fps (ligero para Android Go)
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            try {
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
            } catch {
              // Medidor opcional: si falla AudioContext, grabar igual
            }
          }

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
          };

          recorder.onstop = () => {
            const durationMs = Math.min(
              maxMs,
              Math.max(100, Date.now() - startTimeRef.current)
            );
            const effectiveMime =
              recorder.mimeType || mime || chunksRef.current[0]?.type || "audio/webm";
            const rawBlob = new Blob(chunksRef.current, { type: effectiveMime });
            void finalizeRecordedBlob(
              rawBlob,
              durationMs,
              effectiveMime,
              "mediarecorder"
            );
          };

          recorder.start(250);
          startedMediaRecorder = true;
        } catch {
          startedMediaRecorder = false;
        }
      }

      // Alternativa robusta: grabador WAV 16 kHz por Web Audio API si MediaRecorder no existe o falló
      if (!startedMediaRecorder) {
        const { startWavFallbackRecorder } = await import("@/lib/wavRecorder");
        wavRecorderRef.current = startWavFallbackRecorder(stream, (peak) => {
          if (peak > maxPeakRef.current) maxPeakRef.current = peak;
          setLevel(peak);
          if (peak >= 0.96) setClipped(true);
        });
      }

      startTimeRef.current = Date.now();
      setElapsedMs(0);
      setIsRecording(true);
      setStatusLive("Grabando audio en miskito.");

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
    if (file.size < 100) {
      setWarningMsg("El archivo está vacío o dañado. Intenta con otro audio.");
      return;
    }
    if (file.size > maxBytes) {
      setWarningMsg("El archivo es demasiado grande (máximo 750 KB).");
      return;
    }
    const baseMime = (file.type || "audio/webm").split(";")[0]!.trim().toLowerCase();
    const allowed = ["audio/webm", "audio/mp4", "audio/x-m4a", "audio/ogg", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/wave"];
    if (!allowed.includes(baseMime)) {
      setWarningMsg("Formato de audio no compatible. Usa WebM, M4A, OGG, MP3 o WAV.");
      return;
    }
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    const url = URL.createObjectURL(file);
    const realMs = await readAudioFileDurationMs(url, maxMs);
    setRecordedBlob(file);
    setRecordedUrl(url);
    setRecordedMs(realMs);
    setRecordedMime(baseMime);
    setRecorderModeUsed("file_upload");
    setWarningMsg(null);
    setStep("review");
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().then(
        () => setIsPlaying(true),
        () => setIsPlaying(false)
      );
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleRetry = () => {
    setWarningMsg(null);
    setStep("record");
  };

  const resetTake = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    setPlayProgress(0);
    setWarningMsg(null);
    setMicDenied(false);
    setRecordedBlob(null);
    setElapsedMs(0);
    setLevel(0);
    setClipped(false);
  };

  const openPrompt = (id: string) => {
    resetTake();
    setFlashMsg(null);
    setMode("guided");
    setCurrentId(id);
    setStep("record");
    window.scrollTo(0, 0);
  };

  const openNextPending = () => {
    const next = findNext(null);
    if (next) {
      openPrompt(next.id);
    } else if (unitFilter) {
      setStatusFilter("pending");
      setFlashMsg(STRINGS.categories.unitCompletedFlash(unitLabel(unitFilter)));
    } else {
      setStep("thanks");
    }
  };

  const backToList = () => {
    if (isRecording) return;
    resetTake();
    setFlashMsg(null);
    setMode("guided");
    setStep("pick");
  };

  const handleSelectUnit = (nextUnit: string) => {
    if (isRecording) return;
    setUnitFilter(nextUnit);
    setVisibleCount(PAGE_SIZE);

    if (step === "pick") {
      setFlashMsg(null);
      return;
    }

    if (
      step === "record" &&
      mode === "guided" &&
      currentPrompt &&
      nextUnit === unitFilter &&
      (nextUnit === "" || currentPrompt.unit_id === nextUnit)
    ) {
      return;
    }

    resetTake();
    setMode("guided");
    const next = findNext(null, undefined, undefined, nextUnit);
    if (next) {
      setCurrentId(next.id);
      setStep("record");
      setFlashMsg(
        nextUnit
          ? STRINGS.categories.switchedFlash(unitLabel(nextUnit))
          : STRINGS.categories.switchedAllFlash
      );
      window.scrollTo(0, 0);
    } else {
      setStatusFilter("pending");
      setStep("pick");
      setFlashMsg(
        nextUnit
          ? STRINGS.categories.unitCompletedFlash(unitLabel(nextUnit))
          : STRINGS.picker.allDoneHere
      );
      window.scrollTo(0, 0);
    }
  };

  const handleSkip = () => {
    if (isRecording || !currentPrompt) return;
    const skippedId = currentPrompt.id;
    const nextSkipped = Array.from(new Set([...skippedIds, skippedId]));
    setSkippedIds(nextSkipped);
    writeStoredIds(SKIPPED_KEY_PREFIX + token, nextSkipped);
    const next = findNext(skippedId, undefined, skippedId);
    if (next) {
      openPrompt(next.id);
      setFlashMsg(STRINGS.picker.skippedFlash);
    } else {
      backToList();
      setStatusFilter("pending");
      setFlashMsg(
        unitFilter
          ? STRINGS.categories.unitNoMoreToSkipFlash(unitLabel(unitFilter))
          : STRINGS.categories.allNoMoreToSkipFlash
      );
    }
  };

  const handleSend = async () => {
    if (!identity || !recordedBlob || sendingRef.current) return;
    if (recordedMs < 600) {
      setWarningMsg(STRINGS.recorder.tooShort);
      return;
    }
    if (recordedBlob.size > maxBytes) {
      setWarningMsg("El audio supera los 750 KB.");
      return;
    }

    const textEs =
      mode === "guided" ? (currentPrompt?.text_es ?? "") : freeEs.trim();
    const textMi =
      mode === "guided" ? (currentPrompt?.text_mi ?? "") : freeMi.trim();
    const promptId = mode === "guided" ? (currentPrompt?.id ?? null) : null;

    sendingRef.current = true;
    setIsSending(true);
    try {
      const { enqueueRecording, StorageQuotaError } = await import(
        "@/lib/offlineQueue"
      );
      try {
        await enqueueRecording({
          client_uuid: generateClientUuid(),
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
          device_info: collectDeviceInfo(recorderModeUsed),
          created_at: Date.now(),
        });
      } catch (err) {
        if (err instanceof StorageQuotaError) {
          setStorageWarning(true);
          setWarningMsg(STRINGS.recorder.storageLow);
          return;
        }
        throw err;
      }
    } catch {
      setWarningMsg(STRINGS.recorder.errorGeneric);
      return;
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }

    await refreshQueueState();
    setStatusLive(
      navigator.onLine
        ? STRINGS.recorder.savedOnPhone
        : STRINGS.recorder.offlineNotice
    );
    setWarningMsg(null);
    setRecordedBlob(null);

    if (mode === "community_submission") {
      setFreeEs("");
      setFreeMi("");
      setMode("guided");
      setStep("pick");
      setFlashMsg(STRINGS.picker.freeSentFlash);
    } else if (promptId) {
      setSessionDoneIds((prev) => Array.from(new Set([...prev, promptId])));
      if (skippedIds.includes(promptId)) {
        const nextSkipped = skippedIds.filter((id) => id !== promptId);
        setSkippedIds(nextSkipped);
        writeStoredIds(SKIPPED_KEY_PREFIX + token, nextSkipped);
      }
      const next = findNext(promptId, promptId);
      if (next) {
        resetTake();
        setCurrentId(next.id);
        setStep("record");
        setFlashMsg(STRINGS.picker.sentFlash);
        window.scrollTo(0, 0);
      } else if (unitFilter) {
        resetTake();
        setStatusFilter("pending");
        setStep("pick");
        setFlashMsg(STRINGS.categories.unitCompletedFlash(unitLabel(unitFilter)));
        window.scrollTo(0, 0);
      } else {
        setStep("thanks");
      }
    } else {
      setStep("pick");
    }

    if (navigator.onLine) {
      void syncQueue(false);
    }
  };

  const pendingCount = queue.length;
  const failedCount = queue.filter((q) => q.attempts > 0).length;
  const progressRatio =
    activeTotal > 0 ? Math.min(1, activeDone / activeTotal) : 0;
  const hasCategories = units.length > 0;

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

      {hasCategories && (
        <CategoryNav
          units={units}
          selectedUnit={unitFilter}
          totalPrompts={sortedPrompts.length}
          doneTotal={doneTotal}
          disabled={isRecording}
          sheetOpen={catSheetOpen}
          onSheetOpenChange={setCatSheetOpen}
          onSelectUnit={handleSelectUnit}
        />
      )}

      <main className={`page-shell ${hasCategories ? "page-shell-with-cats" : ""}`}>
        <div className="sr-only" aria-live="polite">
          {statusLive}
        </div>

        {storageWarning && (
          <div className="banner-warn" role="status">
            {STRINGS.recorder.storageLow}
          </div>
        )}

        {step === "pick" && (
          <section className="section-block">
            <div className="row-between">
              <h1 className="h3">{STRINGS.picker.title}</h1>
              <span className="small-copy">
                {STRINGS.picker.progress(activeDone, activeTotal)}
              </span>
            </div>
            <div className="progress-track mt-2" aria-hidden="true">
              <div
                className="progress-fill"
                style={{ transform: `scaleX(${progressRatio})` }}
              />
            </div>
            {activeUnitSummary && (
              <div className="mt-2">
                <CategoryBadge
                  unitId={activeUnitSummary.id}
                  label={activeUnitSummary.label}
                />
              </div>
            )}

            {flashMsg && (
              <p className="text-ok mt-3" role="status">
                {flashMsg}
              </p>
            )}

            <div className="stack-2 mt-4">
              <button
                type="button"
                className="btn-primary btn-full"
                disabled={activeDone >= activeTotal}
                onClick={openNextPending}
              >
                {STRINGS.picker.nextBtn}
              </button>
              <button
                type="button"
                className="btn-secondary btn-full"
                onClick={() => {
                  setFlashMsg(null);
                  setStep("free_form");
                }}
              >
                + {STRINGS.recorder.freeModeTab}
              </button>
            </div>

            {sortedPrompts.length > 0 && (
              <>
                <div className="picker-filters mt-6">
                  <label className="sr-only" htmlFor="pick-search">
                    {STRINGS.picker.searchLabel}
                  </label>
                  <input
                    id="pick-search"
                    type="search"
                    className="input-ctrl"
                    placeholder={STRINGS.picker.searchPlaceholder}
                    value={query}
                    autoComplete="off"
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setVisibleCount(PAGE_SIZE);
                    }}
                  />

                  <div
                    className="segmented"
                    role="tablist"
                    aria-label={STRINGS.picker.statusLabel}
                  >
                    {(
                      [
                        ["pending", STRINGS.picker.tabPending(pendingInView)],
                        [
                          "done",
                          STRINGS.picker.tabDone(baseForCounts.length - pendingInView),
                        ],
                        ["all", STRINGS.picker.tabAll],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={statusFilter === key}
                        className={`segmented-btn ${statusFilter === key ? "segmented-btn-active" : ""}`}
                        onClick={() => {
                          setStatusFilter(key);
                          setVisibleCount(PAGE_SIZE);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {visiblePrompts.length === 0 ? (
                  <div className="empty-state mt-4">
                    <p className="small-copy">
                      {query.trim()
                        ? STRINGS.picker.noResults
                        : statusFilter === "pending"
                          ? STRINGS.picker.allDoneHere
                          : STRINGS.picker.noneDone}
                    </p>
                    {!query.trim() && statusFilter === "pending" && units.length > 1 && (
                      <button
                        type="button"
                        className="btn-secondary btn-full mt-3"
                        onClick={() => setCatSheetOpen(true)}
                      >
                        {STRINGS.categories.chooseAnotherBtn}
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="prompt-list mt-4">
                    {visiblePrompts.slice(0, visibleCount).map((p) => {
                      const done = doneIds.has(p.id);
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            className="prompt-row"
                            onClick={() => openPrompt(p.id)}
                          >
                            <span className="prompt-row-text">
                              <span className="prompt-row-mi">{p.text_mi}</span>
                              <span className="prompt-row-es">{p.text_es}</span>
                            </span>
                            <span
                              className={done ? "prompt-row-done" : "prompt-row-go"}
                              aria-label={done ? STRINGS.picker.doneMark : undefined}
                            >
                              {done ? "✓" : "›"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {visiblePrompts.length > visibleCount && (
                  <button
                    type="button"
                    className="btn-secondary btn-full mt-4"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  >
                    {STRINGS.picker.moreBtn(visiblePrompts.length - visibleCount)}
                  </button>
                )}
              </>
            )}

            {sortedPrompts.length === 0 && (
              <div className="card mt-6">
                <h2 className="h3">{STRINGS.recorder.emptyTitle}</h2>
                <p className="small-copy mt-2">{STRINGS.recorder.emptyBody}</p>
              </div>
            )}
          </section>
        )}

        {step === "free_form" && (
          <section className="section-block">
            <div className="nav-row">
              <button type="button" className="link-btn" onClick={backToList}>
                ‹ {STRINGS.picker.backBtn}
              </button>
            </div>
            <h1 className="h3 mt-2">{STRINGS.recorder.freeModeTab}</h1>
            <p className="small-copy mt-1">{STRINGS.picker.freeHelp}</p>
            <div className="card mt-4">
              <label className="field-label" htmlFor="free-mi">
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

              <label className="field-label mt-4" htmlFor="free-es">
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

              <button
                type="button"
                className="btn-primary btn-full mt-6"
                disabled={!freeEs.trim() || !freeMi.trim()}
                onClick={() => {
                  resetTake();
                  setMode("community_submission");
                  setStep("record");
                }}
              >
                {STRINGS.recorder.freeContinueBtn}
              </button>
            </div>
          </section>
        )}

        {step === "record" && (
          <section className="section-block">
            {mode === "guided" && !currentPrompt ? (
              <div className="card">
                <h2 className="h3">{STRINGS.recorder.emptyTitle}</h2>
                <p className="small-copy mt-2">{STRINGS.recorder.emptyBody}</p>
                <button
                  type="button"
                  className="btn-primary btn-full mt-4"
                  onClick={backToList}
                >
                  {STRINGS.picker.backBtn}
                </button>
              </div>
            ) : (
              <>
                <div className="nav-row">
                  <button
                    type="button"
                    className="link-btn"
                    disabled={isRecording}
                    onClick={backToList}
                  >
                    ‹ {STRINGS.picker.backBtn}
                  </button>
                </div>

                {flashMsg && (
                  <p className="text-ok small-copy" role="status">
                    {flashMsg}
                  </p>
                )}

                <div className="card mt-2">
                  {mode === "guided" && currentPrompt ? (
                    <CategoryBadge
                      unitId={currentPrompt.unit_id}
                      label={unitLabel(currentPrompt.unit_id)}
                      suffix={
                        doneIds.has(currentPrompt.id)
                          ? ` · ${STRINGS.picker.alreadyDone}`
                          : undefined
                      }
                    />
                  ) : (
                    <p className="prompt-unit">{STRINGS.recorder.freeModeTab}</p>
                  )}
                  <p className="prompt-es mt-1">
                    {mode === "guided" ? currentPrompt?.text_es : freeEs}
                  </p>
                  <h2 className="prompt-mi mt-2">
                    {mode === "guided" ? currentPrompt?.text_mi : freeMi}
                  </h2>
                  {mode === "guided" && currentPrompt?.phonetic_hint && (
                    <p className="small-copy mt-2">
                      {currentPrompt.phonetic_hint}
                    </p>
                  )}
                </div>

                {micDenied ? (
                  <div className="card mt-4">
                    <p className="text-danger">{STRINGS.recorder.micDeniedTitle}</p>
                    <p className="small-copy mt-2">
                      {STRINGS.recorder.micDeniedBody}
                    </p>
                    <label
                      className="btn-secondary btn-full mt-4"
                      htmlFor="audio-file-input"
                    >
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
                          clipped
                            ? "meter-red"
                            : level > 0.7
                              ? "meter-amber"
                              : "meter-green"
                        }`}
                        style={{
                          transform: `scaleY(${Math.max(0.08, Math.min(1, level))})`,
                        }}
                      />
                    </div>

                    <button
                      type="button"
                      className={`rec-btn ${isRecording ? "rec-btn-active" : ""}`}
                      onClick={isRecording ? stopRecording : startRecording}
                      aria-label={
                        isRecording
                          ? STRINGS.recorder.stopBtn
                          : STRINGS.recorder.recordBtn
                      }
                    >
                      {isRecording ? (
                        <svg
                          width="28"
                          height="28"
                          viewBox="0 0 28 28"
                          aria-hidden="true"
                        >
                          <rect
                            x="6"
                            y="6"
                            width="16"
                            height="16"
                            rx="3"
                            fill="#ffffff"
                          />
                        </svg>
                      ) : (
                        <svg
                          width="32"
                          height="32"
                          viewBox="0 0 32 32"
                          aria-hidden="true"
                        >
                          <rect
                            x="12"
                            y="5"
                            width="8"
                            height="14"
                            rx="4"
                            fill="#ffffff"
                          />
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
                  </div>
                )}

                {mode === "guided" && (
                  <div className="skip-row mt-6">
                    <button
                      type="button"
                      className="btn-skip btn-full"
                      disabled={isRecording}
                      onClick={handleSkip}
                    >
                      <span>{STRINGS.recorder.skipPhraseBtn}</span>
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polygon points="5 4 15 12 5 20 5 4" />
                        <line x1="19" y1="5" x2="19" y2="19" />
                      </svg>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {step === "review" && (
          <section className="section-block">
            <div className="card">
              {mode === "guided" && currentPrompt && (
                <div className="mb-2">
                  <CategoryBadge
                    unitId={currentPrompt.unit_id}
                    label={unitLabel(currentPrompt.unit_id)}
                  />
                </div>
              )}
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
                      setPlayProgress(
                        dur > 0 ? Math.min(1, el.currentTime / dur) : 0
                      );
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
                    aria-label="Progreso de reproducción"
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
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleRetry}
                >
                  {STRINGS.recorder.retryBtn}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={isSending}
                  onClick={() => void handleSend()}
                >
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
            <p className="small-copy mt-2">
              {STRINGS.recorder.progressEncouragement}
            </p>

            {pendingCount > 0 && (
              <div className="banner-warn mt-4" role="alert">
                {STRINGS.thanks.pendingWarn(pendingCount)}
              </div>
            )}

            <div className="stack-2 mt-6">
              <button
                type="button"
                className="btn-primary btn-full"
                onClick={backToList}
              >
                {STRINGS.picker.seeAllBtn}
              </button>
              <button
                type="button"
                className="btn-secondary btn-full"
                onClick={() => setStep("free_form")}
              >
                + {STRINGS.recorder.freeModeTab}
              </button>
              <button
                type="button"
                className="link-btn"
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
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={STRINGS.queueSheet.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheetOpen(false);
          }}
        >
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
