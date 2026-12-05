/**
 * Captura de audio robusta para teléfonos de gama baja.
 * Funciones puras (sin React) para poder probarlas con Vitest:
 *  - elección de códec con respaldos (`MediaRecorder.isTypeSupported`)
 *  - clasificación de errores de `getUserMedia` / `MediaRecorder` en mensajes cortos
 *  - límites de duración y tamaño
 */

/** Orden de preferencia: Opus en WebM (Chrome/Android), MP4/AAC (Safari/iOS), Ogg (Firefox). */
export const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
  "audio/mpeg",
] as const;

export type CaptureMode = "mediarecorder" | "wav_fallback";

export interface CapturePlan {
  mode: CaptureMode;
  /** MIME pedido a MediaRecorder ("" = el que elija el navegador). */
  mime: string;
}

interface MediaRecorderLike {
  isTypeSupported?: (type: string) => boolean;
}

/**
 * Decide cómo grabar. Sin `MediaRecorder` → WAV por Web Audio.
 * Con `MediaRecorder` pero sin `isTypeSupported` → MediaRecorder con MIME por defecto.
 */
export function planCapture(mr: MediaRecorderLike | undefined | null): CapturePlan {
  if (!mr) return { mode: "wav_fallback", mime: "audio/wav" };
  if (typeof mr.isTypeSupported !== "function") return { mode: "mediarecorder", mime: "" };
  for (const c of MIME_CANDIDATES) {
    try {
      if (mr.isTypeSupported(c)) return { mode: "mediarecorder", mime: c };
    } catch {
      // Algunos WebView antiguos lanzan en vez de devolver false
    }
  }
  // Ningún candidato declarado: mejor WAV seguro que un formato desconocido
  return { mode: "wav_fallback", mime: "audio/wav" };
}

/** MIME base sin parámetros, en minúsculas: «audio/webm;codecs=opus» → «audio/webm». */
export function baseMime(mime: string | null | undefined, fallback = "audio/webm"): string {
  const b = (mime || "").split(";")[0]?.trim().toLowerCase();
  return b || fallback;
}

export type CaptureErrorKind =
  | "denied"
  | "no_device"
  | "busy"
  | "insecure"
  | "unsupported"
  | "interrupted"
  | "too_big"
  | "unknown";

/** Mensajes cortos en español, sin jerga técnica. */
export const CAPTURE_MESSAGES: Record<CaptureErrorKind, string> = {
  denied: "No tenemos permiso para el micrófono. Actívalo en los ajustes del navegador o sube un audio.",
  no_device: "No encontramos un micrófono en este teléfono. Puedes subir un audio.",
  busy: "El micrófono está ocupado (¿una llamada u otra app?). Ciérrala e intenta de nuevo.",
  insecure: "Este navegador no permite grabar aquí. Abre el enlace en Chrome actualizado.",
  unsupported: "Este navegador no puede grabar. Puedes subir un audio desde tu teléfono.",
  interrupted: "La grabación se detuvo (llamada, pantalla bloqueada o cambio de app). Escúchala o graba otra vez.",
  too_big: "Se alcanzó el tamaño máximo. Guardamos lo grabado hasta ahí.",
  unknown: "No se pudo usar el micrófono. Intenta de nuevo o sube un audio.",
};

/** Traduce un error de getUserMedia/MediaRecorder a un tipo conocido. */
export function classifyCaptureError(err: unknown): CaptureErrorKind {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: unknown }).name ?? "")
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return "no_device";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    case "NotSupportedError":
    case "TypeError":
      return "unsupported";
    default:
      return "unknown";
  }
}

/** ¿Hay que mostrar la subida de archivo como alternativa? */
export function needsFileFallback(kind: CaptureErrorKind): boolean {
  return kind === "denied" || kind === "no_device" || kind === "insecure" || kind === "unsupported";
}

/** Límites efectivos: nunca más de lo que acepta el servidor. */
export function captureLimits(maxMs: number, maxBytes: number) {
  return {
    /** se corta un poco antes del máximo del servidor para tener margen */
    stopAtMs: Math.max(1000, maxMs - 300),
    /** tope de bytes acumulados en memoria durante la grabación (margen para la cabecera) */
    stopAtBytes: Math.max(10_000, Math.floor(maxBytes * 0.97)),
  };
}

/** Duración mínima útil de una toma. */
export const MIN_TAKE_MS = 600;

/** Formatea milisegundos como m:ss. */
export function formatSeconds(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
