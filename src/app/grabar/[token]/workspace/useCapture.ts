"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CAPTURE_MESSAGES,
  MIN_TAKE_MS,
  baseMime,
  captureLimits,
  classifyCaptureError,
  formatSeconds,
  planCapture,
  type CaptureErrorKind,
} from "@/lib/audioCapture";
import type { WavRecorderHandle } from "@/lib/wavRecorder";
import { STRINGS } from "@/lib/strings.es";

export type RecorderMode = "mediarecorder" | "wav_fallback" | "file_upload";

/** Metadatos de la toma. El Blob NO va en el estado de React (vive en un ref). */
export interface TakeMeta {
  url: string;
  ms: number;
  mime: string;
  bytes: number;
  mode: RecorderMode;
  warning: string | null;
  /** id incremental para remontar el reproductor */
  seq: number;
}

const ALLOWED_FILE_MIME = [
  "audio/webm",
  "audio/mp4",
  "audio/x-m4a",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
];

function readAudioFileDurationMs(url: string, maxMs: number): Promise<number> {
  return new Promise((resolve) => {
    const probe = document.createElement("audio");
    const done = (ms: number) => {
      probe.removeAttribute("src");
      probe.load();
      resolve(Math.min(maxMs, Math.max(MIN_TAKE_MS, Math.round(ms))));
    };
    const timer = setTimeout(() => done(4000), 2500);
    probe.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration * 1000 : 4000);
    };
    probe.onerror = () => {
      clearTimeout(timer);
      done(4000);
    };
    probe.preload = "metadata";
    probe.src = url;
  });
}

/**
 * Grabación de una toma con:
 * - MediaRecorder con el mejor códec disponible y respaldo WAV (Web Audio) si no existe o falla;
 * - corte automático por duración y por tamaño;
 * - parada limpia si la pestaña pasa a segundo plano, entra una llamada o se desconecta el micrófono;
 * - liberación garantizada de pistas del micrófono y AudioContext;
 * - medidor y cronómetro que escriben directo en el DOM (sin re-renderizar React 15 veces/s).
 */
export function useCapture({ maxMs, maxBytes }: { maxMs: number; maxBytes: number }) {
  const [status, setStatus] = useState<"idle" | "starting" | "recording">("idle");
  const [error, setError] = useState<CaptureErrorKind | null>(null);
  const [clipped, setClipped] = useState(false);
  const [take, setTake] = useState<TakeMeta | null>(null);

  const blobRef = useRef<Blob | null>(null);
  const meterRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<HTMLSpanElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const wavRef = useRef<WavRecorderHandle | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startAtRef = useRef(0);
  const peakRef = useRef(0);
  const clippedRef = useRef(false);
  const bytesRef = useRef(0);
  const chunksRef = useRef<Blob[]>([]);
  const stopReasonRef = useRef<CaptureErrorKind | null>(null);
  const seqRef = useRef(0);
  const takeUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const limits = captureLimits(maxMs, maxBytes);

  const paintLevel = useCallback((peak: number) => {
    if (peak > peakRef.current) peakRef.current = peak;
    const el = meterRef.current;
    if (el) {
      el.style.transform = `scaleX(${Math.max(0.04, Math.min(1, peak * 1.4))})`;
      el.dataset.level = peak >= 0.96 ? "red" : peak > 0.7 ? "amber" : "ok";
    }
    if (peak >= 0.96 && !clippedRef.current) {
      clippedRef.current = true;
      setClipped(true);
    }
  }, []);

  const releaseHardware = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    streamRef.current = null;
    if (ctxRef.current) void ctxRef.current.close().catch(() => {});
    ctxRef.current = null;
  }, []);

  const revokeTakeUrl = useCallback(() => {
    if (takeUrlRef.current) URL.revokeObjectURL(takeUrlRef.current);
    takeUrlRef.current = null;
  }, []);

  const finalize = useCallback(
    async (raw: Blob, durationMs: number, mime: string, mode: RecorderMode) => {
      let blob = raw;
      if (baseMime(mime) === "audio/webm") {
        try {
          const { ensureWebmDuration } = await import("@/lib/webmDuration");
          blob = await ensureWebmDuration(raw, durationMs);
        } catch {
          // sin el módulo (sin conexión y sin caché): se usa el audio tal cual
        }
      }
      if (!mountedRef.current) return;
      revokeTakeUrl();
      const url = URL.createObjectURL(blob);
      takeUrlRef.current = url;
      blobRef.current = blob;

      let warning: string | null = null;
      if (stopReasonRef.current) warning = CAPTURE_MESSAGES[stopReasonRef.current];
      else if (durationMs < MIN_TAKE_MS) warning = STRINGS.recorder.tooShort;
      else if (peakRef.current >= 0.96) warning = STRINGS.recorder.tooLoud;
      if (blob.size > maxBytes) warning = STRINGS.recorder.tooBig;
      if (blob.size < 100) warning = STRINGS.recorder.tooShort;

      seqRef.current += 1;
      setTake({
        url,
        ms: durationMs,
        mime: baseMime(mime || blob.type),
        bytes: blob.size,
        mode,
        warning,
        seq: seqRef.current,
      });
    },
    [maxBytes, revokeTakeUrl]
  );

  const stop = useCallback(
    (reason: CaptureErrorKind | null = null) => {
      if (!streamRef.current && !wavRef.current && !recorderRef.current) return;
      if (reason && !stopReasonRef.current) stopReasonRef.current = reason;
      const durationMs = Math.min(maxMs, Math.max(100, Date.now() - startAtRef.current));

      const wav = wavRef.current;
      if (wav) {
        wavRef.current = null;
        const blob = wav.stop();
        releaseHardware();
        setStatus("idle");
        // Duración real según las muestras (Web Audio puede tardar en arrancar en teléfonos lentos)
        const dataMs = Math.round(((Math.max(0, blob.size - 44) / 2) / 16_000) * 1000);
        void finalize(blob, Math.min(durationMs, dataMs), "audio/wav", "wav_fallback");
        return;
      }
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop(); // onstop → finalize
        } catch {
          recorderRef.current = null;
        }
      }
      releaseHardware();
      setStatus("idle");
    },
    [finalize, maxMs, releaseHardware]
  );

  const stopRef = useRef(stop);
  stopRef.current = stop;

  const startMeterAndTimer = useCallback(
    (stream: MediaStream, withAnalyser: boolean) => {
      if (withAnalyser) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          try {
            const ctx = new Ctx();
            ctxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let last = 0;
            const tick = (ts: number) => {
              if (ts - last >= 66) {
                // ≤ 15 cuadros/s: suficiente y barato en Android Go
                last = ts;
                analyser.getByteTimeDomainData(data);
                let peak = 0;
                for (let i = 0; i < data.length; i++) {
                  const v = Math.abs((data[i]! - 128) / 128);
                  if (v > peak) peak = v;
                }
                paintLevel(peak);
              }
              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
          } catch {
            // el medidor es opcional
          }
        }
      }
      startAtRef.current = Date.now();
      if (timerRef.current) timerRef.current.textContent = formatSeconds(0);
      tickRef.current = setInterval(() => {
        const ms = Date.now() - startAtRef.current;
        if (timerRef.current) timerRef.current.textContent = formatSeconds(ms);
        if (ms >= limits.stopAtMs) stopRef.current(null);
      }, 200);
    },
    [limits.stopAtMs, paintLevel]
  );

  const start = useCallback(async () => {
    if (status !== "idle") return;
    setError(null);
    setClipped(false);
    clippedRef.current = false;
    peakRef.current = 0;
    bytesRef.current = 0;
    chunksRef.current = [];
    stopReasonRef.current = null;

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setError("insecure");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("unsupported");
      return;
    }
    setStatus("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
    } catch (err) {
      setStatus("idle");
      setError(classifyCaptureError(err));
      return;
    }
    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    // Micrófono desconectado, llamada entrante o el sistema lo quita: parar y conservar lo grabado
    stream.getAudioTracks().forEach((t) => {
      t.onended = () => stopRef.current("interrupted");
    });

    const plan = planCapture(typeof MediaRecorder === "undefined" ? null : MediaRecorder);
    let started = false;
    if (plan.mode === "mediarecorder") {
      try {
        const rec = new MediaRecorder(
          stream,
          plan.mime ? { mimeType: plan.mime, audioBitsPerSecond: 48_000 } : { audioBitsPerSecond: 48_000 }
        );
        recorderRef.current = rec;
        rec.ondataavailable = (ev) => {
          if (!ev.data || ev.data.size === 0) return;
          chunksRef.current.push(ev.data);
          bytesRef.current += ev.data.size;
          if (bytesRef.current >= limits.stopAtBytes) stopRef.current("too_big");
        };
        rec.onerror = () => stopRef.current("interrupted");
        rec.onstop = () => {
          const chunks = chunksRef.current;
          chunksRef.current = [];
          recorderRef.current = null;
          const duration = Math.min(maxMs, Math.max(100, Date.now() - startAtRef.current));
          const mime = rec.mimeType || plan.mime || chunks[0]?.type || "audio/webm";
          if (chunks.length === 0) {
            if (mountedRef.current) setError(stopReasonRef.current ?? "unknown");
            return;
          }
          void finalize(new Blob(chunks, { type: mime }), duration, mime, "mediarecorder");
        };
        rec.start(1000);
        started = true;
      } catch {
        recorderRef.current = null;
        started = false;
      }
    }

    if (!started) {
      // Respaldo: WAV 16 kHz mono por Web Audio (≈ 32 KB/s, 15 s ≈ 480 KB)
      try {
        const { startWavFallbackRecorder } = await import("@/lib/wavRecorder");
        wavRef.current = startWavFallbackRecorder(stream, paintLevel);
      } catch (err) {
        releaseHardware();
        setStatus("idle");
        setError(classifyCaptureError(err) === "unknown" ? "unsupported" : classifyCaptureError(err));
        return;
      }
    }

    startMeterAndTimer(stream, started);
    setStatus("recording");
  }, [finalize, limits.stopAtBytes, maxMs, paintLevel, releaseHardware, startMeterAndTimer, status]);

  /** Descarta la toma actual y libera su URL. */
  const discard = useCallback(() => {
    blobRef.current = null;
    revokeTakeUrl();
    setTake(null);
    setError(null);
    setClipped(false);
  }, [revokeTakeUrl]);

  /** Alternativa sin micrófono: audio elegido desde el teléfono. */
  const loadFile = useCallback(
    async (file: File): Promise<string | null> => {
      if (file.size < 100) return STRINGS.recorder.fileEmpty;
      if (file.size > maxBytes) return STRINGS.recorder.fileTooBig;
      const mime = baseMime(file.type);
      if (!ALLOWED_FILE_MIME.includes(mime)) return STRINGS.recorder.fileBadFormat;
      revokeTakeUrl();
      const url = URL.createObjectURL(file);
      takeUrlRef.current = url;
      const ms = await readAudioFileDurationMs(url, maxMs);
      if (!mountedRef.current) return null;
      blobRef.current = file;
      seqRef.current += 1;
      setError(null);
      setTake({ url, ms, mime, bytes: file.size, mode: "file_upload", warning: null, seq: seqRef.current });
      return null;
    },
    [maxBytes, maxMs, revokeTakeUrl]
  );

  // Pestaña a segundo plano, pantalla bloqueada o cambio de app durante la grabación
  useEffect(() => {
    if (status !== "recording") return;
    const onHide = () => {
      if (document.visibilityState === "hidden") stopRef.current("interrupted");
    };
    const onPageHide = () => stopRef.current("interrupted");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [status]);

  // Al desmontar: soltar micrófono, AudioContext y URL
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      wavRef.current?.cancel();
      wavRef.current = null;
      const rec = recorderRef.current;
      if (rec) {
        rec.ondataavailable = null;
        rec.onstop = null;
        try {
          if (rec.state !== "inactive") rec.stop();
        } catch {
          // ignorar
        }
      }
      recorderRef.current = null;
      chunksRef.current = [];
      releaseHardware();
      revokeTakeUrl();
      blobRef.current = null;
    };
  }, [releaseHardware, revokeTakeUrl]);

  return {
    status,
    isRecording: status === "recording",
    error,
    clipped,
    take,
    blobRef,
    meterRef,
    timerRef,
    start,
    stop: () => stop(null),
    discard,
    loadFile,
    setError,
  };
}

export type CaptureApi = ReturnType<typeof useCapture>;
