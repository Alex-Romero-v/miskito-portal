import { describe, expect, it } from "vitest";
import { sha256Hex, sha256Sync } from "@/lib/sha256";
import { generateClientUuid } from "@/lib/uuid";
import { buildCsv, escapeCsvCell } from "@/lib/csv";
import { encodeWavMono16k } from "@/lib/wavRecorder";

describe("sha256, uuid, csv y wavRecorder", () => {
  it("calcula SHA-256 exacto con vectores estándar NIST (sync y async)", async () => {
    const empty = new Uint8Array(0);
    const abc = new TextEncoder().encode("abc");

    const emptyExpected =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const abcExpected =
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    expect(sha256Sync(empty)).toBe(emptyExpected);
    expect(sha256Sync(abc)).toBe(abcExpected);
    expect(await sha256Hex(empty)).toBe(emptyExpected);
    expect(await sha256Hex(abc)).toBe(abcExpected);
  });

  it("genera UUID v4 válidos sin depender de crypto.randomUUID", () => {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const set = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const id = generateClientUuid();
      expect(id).toMatch(uuidRegex);
      set.add(id);
    }
    expect(set.size).toBe(30);
  });

  it("genera CSV RFC-4180 con BOM UTF-8 y protección contra inyección de fórmulas", () => {
    expect(escapeCsvCell('hola, "mundo"')).toBe('"hola, ""mundo"""');
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");

    const csv = buildCsv(
      ["id", "text_mi", "sha256"],
      [{ id: "1", text_mi: "Naksa, ¿nahki sa?", sha256: "a".repeat(64) }]
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Naksa, ¿nahki sa?"');
  });

  it("codifica un archivo WAV PCM mono 16 kHz válido", async () => {
    const samples = new Int16Array(1600); // 0.1 s a 16 kHz
    const wavBlob = encodeWavMono16k([samples], 16000);
    expect(wavBlob.type).toBe("audio/wav");
    expect(wavBlob.size).toBe(44 + 1600 * 2);
    const bytes = new Uint8Array(await wavBlob.arrayBuffer());
    expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe("RIFF");
    expect(String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!)).toBe("WAVE");
  });
});
