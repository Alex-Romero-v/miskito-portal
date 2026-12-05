import { describe, expect, it } from "vitest";
import {
  CAPTURE_MESSAGES,
  baseMime,
  captureLimits,
  classifyCaptureError,
  formatSeconds,
  needsFileFallback,
  planCapture,
} from "@/lib/audioCapture";
import { computeRange } from "@/components/VirtualList";

describe("audioCapture — respaldo de códec", () => {
  it("sin MediaRecorder → WAV por Web Audio", () => {
    expect(planCapture(undefined)).toEqual({ mode: "wav_fallback", mime: "audio/wav" });
    expect(planCapture(null)).toEqual({ mode: "wav_fallback", mime: "audio/wav" });
  });
  it("Chrome/Android: Opus en WebM", () => {
    expect(planCapture({ isTypeSupported: (t) => t.startsWith("audio/webm") })).toEqual({
      mode: "mediarecorder",
      mime: "audio/webm;codecs=opus",
    });
  });
  it("Safari/iOS: MP4", () => {
    const plan = planCapture({ isTypeSupported: (t) => t.startsWith("audio/mp4") });
    expect(plan.mode).toBe("mediarecorder");
    expect(baseMime(plan.mime)).toBe("audio/mp4");
  });
  it("Firefox: Ogg Opus", () => {
    expect(planCapture({ isTypeSupported: (t) => t === "audio/ogg;codecs=opus" }).mime).toBe("audio/ogg;codecs=opus");
  });
  it("WebView que lanza en isTypeSupported o no soporta nada → WAV", () => {
    expect(
      planCapture({
        isTypeSupported: () => {
          throw new Error("boom");
        },
      }).mode
    ).toBe("wav_fallback");
    expect(planCapture({ isTypeSupported: () => false }).mode).toBe("wav_fallback");
  });
  it("MediaRecorder sin isTypeSupported → MIME por defecto del navegador", () => {
    expect(planCapture({})).toEqual({ mode: "mediarecorder", mime: "" });
  });
});

describe("audioCapture — errores con mensajes cortos en español", () => {
  const cases: Array<[string, string]> = [
    ["NotAllowedError", "denied"],
    ["SecurityError", "denied"],
    ["NotFoundError", "no_device"],
    ["OverconstrainedError", "no_device"],
    ["NotReadableError", "busy"],
    ["AbortError", "busy"],
    ["NotSupportedError", "unsupported"],
    ["Raro", "unknown"],
  ];
  it.each(cases)("%s → %s", (name, kind) => {
    expect(classifyCaptureError({ name })).toBe(kind);
  });
  it("todos los mensajes existen, son cortos y sin jerga", () => {
    for (const msg of Object.values(CAPTURE_MESSAGES)) {
      expect(msg.length).toBeLessThan(130);
      expect(msg).not.toMatch(/Error|getUserMedia|MediaRecorder|codec/);
    }
  });
  it("ofrece subir archivo solo cuando grabar es imposible", () => {
    expect(needsFileFallback("denied")).toBe(true);
    expect(needsFileFallback("no_device")).toBe(true);
    expect(needsFileFallback("busy")).toBe(false);
    expect(needsFileFallback("interrupted")).toBe(false);
  });
  it("límites por debajo de lo que acepta el servidor", () => {
    const l = captureLimits(15_500, 768_000);
    expect(l.stopAtMs).toBeLessThan(15_500);
    expect(l.stopAtBytes).toBeLessThan(768_000);
    expect(formatSeconds(l.stopAtMs)).toBe("0:15");
    expect(baseMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(baseMime("")).toBe("audio/webm");
  });
});

describe("VirtualList — solo filas visibles", () => {
  it("con 520 frases pinta ~ventana + margen, nunca todas", () => {
    const r = computeRange(300, 740, 520, 84, 4);
    expect(r.start).toBe(0);
    expect(r.end - r.start).toBeLessThanOrEqual(10);
    const mid = computeRange(-20_000, 740, 520, 84, 4);
    expect(mid.end - mid.start).toBeLessThanOrEqual(18);
    expect(mid.start).toBeGreaterThan(200);
    const end = computeRange(-1_000_000, 740, 520, 84, 4);
    expect(end.end).toBe(520);
    expect(computeRange(0, 740, 0, 84, 4)).toEqual({ start: 0, end: 0 });
  });
});
