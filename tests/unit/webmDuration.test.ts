import { describe, expect, it } from "vitest";
import { patchWebmBufferDuration } from "@/lib/webmDuration";

describe("webmDuration", () => {
  it("inyecta el elemento Duration (0x4489) en un segmento Info sin duración", () => {
    // Buffer EBML mínimo con cabecera EBML + segmento Info (0x1549A966) de 4 bytes
    const sample = new Uint8Array(40);
    sample.set([0x1a, 0x45, 0xdf, 0xa3], 0); // EBML header
    sample.set([0x15, 0x49, 0xa9, 0x66], 16); // Info ID
    sample[20] = 0x84; // VINT size = 4
    sample.set([0x2a, 0xd7, 0xb1, 0x81], 21); // TimecodeScale dummy

    const patched = new Uint8Array(patchWebmBufferDuration(sample.buffer, 4250));
    expect(patched.length).toBe(sample.length + 11);
    // Nuevo tamaño del segmento Info = 4 + 11 = 15 (0x8F)
    expect(patched[20]).toBe(0x8f);
    // Verificar presencia de Duration ID (0x44, 0x89)
    expect(patched[25]).toBe(0x44);
    expect(patched[26]).toBe(0x89);
    const view = new DataView(patched.buffer, 28, 8);
    expect(view.getFloat64(0, false)).toBe(4250);
  });
});
