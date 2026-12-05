import { describe, expect, it } from "vitest";
import {
  confirmRecordingSchema,
  generateAnonCode,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_MS,
  normalizeAudioMime,
  parseEndDateParam,
  uploadUrlSchema,
} from "@/lib/validate";

describe("validate", () => {
  it("normaliza y valida MIMEs de audio permitidos", () => {
    expect(normalizeAudioMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(normalizeAudioMime("audio/mp4")).toBe("audio/mp4");
    expect(normalizeAudioMime("audio/x-m4a")).toBe("audio/mp4");
    expect(normalizeAudioMime("video/mp4")).toBeNull();
    expect(normalizeAudioMime("application/octet-stream")).toBeNull();
  });

  it("rechaza tamaños y duraciones fuera de rango", () => {
    const base = {
      token: "tkn_ABCDEF123456",
      contributor_id: "11111111-1111-4111-8111-111111111111",
      client_uuid: "22222222-2222-4222-8222-222222222222",
      mime: "audio/webm",
      bytes: 12000,
      ms: 4000,
    };
    expect(uploadUrlSchema.safeParse(base).success).toBe(true);
    expect(
      uploadUrlSchema.safeParse({ ...base, bytes: MAX_AUDIO_BYTES + 1 }).success
    ).toBe(false);
    expect(
      uploadUrlSchema.safeParse({ ...base, ms: MAX_AUDIO_MS + 1 }).success
    ).toBe(false);
  });

  it("genera códigos anónimos con formato VOZ-xxx", () => {
    const set = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const code = generateAnonCode();
      expect(code).toMatch(/^VOZ-\d{3,4}$/);
      set.add(code);
    }
    expect(set.size).toBeGreaterThan(40);
  });

  it("acepta frases de hasta 300 caracteres en confirmación y ajusta fecha límite 'to'", () => {
    const longText = "a".repeat(250);
    expect(
      confirmRecordingSchema.safeParse({
        token: "tkn_ABCDEF123456",
        contributor_id: "11111111-1111-4111-8111-111111111111",
        client_uuid: "22222222-2222-4222-8222-222222222222",
        prompt_id: "u01_001",
        source_type: "guided",
        text_es: longText,
        text_mi: longText,
        raw_mi_key: "raw_mi/2026/12/22222222-2222-4222-8222-222222222222.webm",
        mime: "audio/webm",
        bytes: 12000,
        ms: 4000,
        sha256: "a".repeat(64),
      }).success
    ).toBe(true);

    const end = parseEndDateParam("2026-12-05");
    expect(end?.toISOString()).toBe("2026-12-05T23:59:59.999Z");
    expect(parseEndDateParam("no-es-fecha")).toBeNull();
  });
});
