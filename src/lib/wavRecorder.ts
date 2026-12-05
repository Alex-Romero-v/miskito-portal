/**
 * Grabador WAV PCM mono 16 kHz / 16-bit de respaldo usando Web Audio API.
 * Se activa únicamente si MediaRecorder no existe o falla en teléfonos
 * Android Go / Chrome antiguo. 15 s @ 16 kHz mono 16-bit ≈ 480 KB (< 750 KB).
 */

export interface WavRecorderHandle {
  stop: () => Blob;
  cancel: () => void;
}

function downsampleBuffer(
  input: Float32Array,
  inputRate: number,
  targetRate: number
): Int16Array {
  if (inputRate <= targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]!));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / targetRate;
  const newLength = Math.round(input.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i]!;
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const s = Math.max(-1, Math.min(1, avg));
    result[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function encodeWavMono16k(chunks: Int16Array[], sampleRate = 16000): Blob {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i]!, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function startWavFallbackRecorder(
  stream: MediaStream,
  onPeak?: (peak: number) => void
): WavRecorderHandle {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  const ctx = new AudioCtx();
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const pcmChunks: Int16Array[] = [];
  const targetRate = 16000;
  let closed = false;

  processor.onaudioprocess = (ev) => {
    if (closed) return;
    const input = ev.inputBuffer.getChannelData(0);
    if (onPeak) {
      let peak = 0;
      for (let i = 0; i < input.length; i += 8) {
        const v = Math.abs(input[i]!);
        if (v > peak) peak = v;
      }
      onPeak(peak);
    }
    pcmChunks.push(downsampleBuffer(input, ctx.sampleRate, targetRate));
  };

  source.connect(processor);
  processor.connect(ctx.destination);

  const teardown = () => {
    if (closed) return;
    closed = true;
    try {
      processor.onaudioprocess = null;
      processor.disconnect();
      source.disconnect();
      void ctx.close().catch(() => {});
    } catch {
      // Ignorar al liberar
    }
  };

  return {
    stop: () => {
      teardown();
      const blob = encodeWavMono16k(pcmChunks, targetRate);
      pcmChunks.length = 0;
      return blob;
    },
    cancel: () => {
      pcmChunks.length = 0;
      teardown();
    },
  };
}
