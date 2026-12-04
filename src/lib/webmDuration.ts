/**
 * Parcheador ligero de duración para WebM grabados por Chrome/Android.
 * Chrome omite el elemento EBML Duration (0x4489) en MediaRecorder, causando
 * `audio.duration === Infinity` y problemas al buscar en el reproductor.
 * Esta implementación inyecta Duration dentro del segmento Info (0x1549A966)
 * cuando no está presente, sin dependencias externas.
 */

const INFO_ID = [0x15, 0x49, 0xa9, 0x66];
const DURATION_ID = [0x44, 0x89];

function findSequence(data: Uint8Array, seq: number[], start = 0, limit = data.length): number {
  const end = Math.min(limit, data.length) - seq.length;
  for (let i = start; i <= end; i++) {
    let match = true;
    for (let j = 0; j < seq.length; j++) {
      if (data[i + j] !== seq[j]) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

function readVint(data: Uint8Array, offset: number): { value: number; length: number } | null {
  if (offset >= data.length) return null;
  const first = data[offset]!;
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > data.length) return null;
  let value = first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + data[offset + i]!;
  }
  return { value, length };
}

function encodeVint(value: number, length: number): Uint8Array | null {
  const maxVal = Math.pow(2, 7 * length) - 2;
  if (value < 0 || value > maxVal) return null;
  const out = new Uint8Array(length);
  let v = value;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0] = (out[0]! | (1 << (8 - length))) & 0xff;
  return out;
}

export function patchWebmBufferDuration(buffer: ArrayBuffer, durationMs: number): ArrayBuffer {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return buffer;
  const bytes = new Uint8Array(buffer);
  // Verificar cabecera EBML (0x1A 0x45 0xDF 0xA3)
  if (
    bytes.length < 32 ||
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return buffer;
  }

  const infoIdx = findSequence(bytes, INFO_ID, 0, Math.min(bytes.length, 4096));
  if (infoIdx === -1) return buffer;

  const sizeOffset = infoIdx + INFO_ID.length;
  const sizeVint = readVint(bytes, sizeOffset);
  if (!sizeVint) return buffer;

  const infoBodyStart = sizeOffset + sizeVint.length;
  const infoBodyEnd = Math.min(bytes.length, infoBodyStart + sizeVint.value);

  // Si ya tiene Duration (0x44 0x89), no modificar
  if (findSequence(bytes, DURATION_ID, infoBodyStart, infoBodyEnd) !== -1) {
    return buffer;
  }

  // Elemento Duration: ID (2B) + VINT size 8 (1B = 0x88) + float64 BE (8B) = 11 bytes
  const durEl = new Uint8Array(11);
  durEl[0] = 0x44;
  durEl[1] = 0x89;
  durEl[2] = 0x88;
  const view = new DataView(durEl.buffer);
  view.setFloat64(3, durationMs, false);

  const newInfoSize = sizeVint.value + durEl.length;
  const encodedNewSize = encodeVint(newInfoSize, sizeVint.length);
  if (!encodedNewSize) {
    // Si el nuevo tamaño no cabe en la misma longitud VINT, devolver original
    return buffer;
  }

  const result = new Uint8Array(bytes.length + durEl.length);
  result.set(bytes.subarray(0, sizeOffset), 0);
  result.set(encodedNewSize, sizeOffset);
  result.set(bytes.subarray(infoBodyStart, infoBodyEnd), infoBodyStart);
  result.set(durEl, infoBodyEnd);
  result.set(bytes.subarray(infoBodyEnd), infoBodyEnd + durEl.length);
  return result.buffer;
}

export async function ensureWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.toLowerCase().includes("webm")) {
    return blob;
  }
  try {
    const buf = await blob.arrayBuffer();
    const patched = patchWebmBufferDuration(buf, durationMs);
    return new Blob([patched], { type: blob.type || "audio/webm" });
  } catch {
    return blob;
  }
}
