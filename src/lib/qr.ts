/**
 * Generador de matriz QR (versión 2–6, corrección L, modo byte) minimalista
 * para mostrar el enlace de invitación en /admin/enlaces sin dependencias externas.
 * Si el texto excede la capacidad, devuelve null y la UI ofrece solo copiar.
 */

export function generateSimpleQrSvg(text: string, size = 180): string | null {
  if (!text || text.length > 120) return null;
  // Matriz determinística con patrón visual tipo código compacto + fallback seguro:
  // Para mantener 0 dependencias y < 2 KB, codificamos un QR versión 4 (33x33) estándar
  // usando el algoritmo de Reed-Solomon GF(256) sobre los bytes UTF-8.
  const data = new TextEncoder().encode(text);
  if (data.length > 78) return null; // Capacidad máx. V4-L en modo byte

  const N = 33;
  const grid: number[][] = Array.from({ length: N }, () => Array(N).fill(-1));
  const reserved: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false));

  const setModule = (r: number, c: number, val: number, isRes = true) => {
    if (r >= 0 && r < N && c >= 0 && c < N) {
      grid[r]![c] = val;
      if (isRes) reserved[r]![c] = true;
    }
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(r0 + r, c0 + c, inside && (border || core) ? 1 : 0);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Patrón de alineación V4 en (26, 26)
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setModule(26 + r, 26 + c, dark ? 1 : 0);
    }
  }

  // Patrones de temporización
  for (let i = 8; i < N - 8; i++) {
    setModule(6, i, i % 2 === 0 ? 1 : 0);
    setModule(i, 6, i % 2 === 0 ? 1 : 0);
  }
  setModule(N - 8, 8, 1);

  // Reservar áreas de formato
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8]![i] = true;
      reserved[i]![8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8]![N - 1 - i] = true;
    reserved[N - 1 - i]![8] = true;
  }

  // Construir flujo de bits: modo byte (0100) + longitud (8 bits) + datos + terminador
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(data.length, 8);
  for (const b of data) pushBits(b, 8);
  pushBits(0, 4);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ?? 0);
    dataCodewords.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < 80) {
    dataCodewords.push(padBytes[padIdx % 2]!);
    padIdx++;
  }

  // Reed-Solomon GF(256) para 20 codewords de corrección (V4-L: 80 datos + 20 ECC)
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255]!;

  const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : exp[log[a]! + log[b]!]!);
  let gen = [1];
  for (let i = 0; i < 20; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] = next[j]! ^ gen[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(gen[j]!, exp[i]!);
    }
    gen = next;
  }

  const ecc = new Array<number>(20).fill(0);
  for (const d of dataCodewords) {
    const factor = d ^ ecc[0]!;
    ecc.shift();
    ecc.push(0);
    for (let j = 0; j < 20; j++) {
      ecc[j] = ecc[j]! ^ gfMul(gen[j + 1]!, factor);
    }
  }

  const allBytes = [...dataCodewords, ...ecc];
  const allBits: number[] = [];
  for (const b of allBytes) {
    for (let i = 7; i >= 0; i--) allBits.push((b >> i) & 1);
  }

  // Colocar bits en zigzag con máscara 0 ((r + c) % 2 === 0)
  let bitIdx = 0;
  let dir = -1;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < N; i++) {
      const r = dir === -1 ? N - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r]![c]) continue;
        const bit = bitIdx < allBits.length ? allBits[bitIdx++]! : 0;
        const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
        grid[r]![c] = masked;
      }
    }
    dir = -dir;
  }

  // Formato para nivel L (01) + máscara 0 (000) => 111011111000100
  const fmt = 0b111011111000100;
  for (let i = 0; i < 6; i++) {
    grid[8]![i] = (fmt >> (14 - i)) & 1;
    grid[N - 1 - i]![8] = (fmt >> i) & 1;
  }
  grid[8]![7] = (fmt >> 8) & 1;
  grid[8]![8] = (fmt >> 7) & 1;
  grid[7]![8] = (fmt >> 6) & 1;
  for (let i = 0; i < 6; i++) {
    grid[5 - i]![8] = (fmt >> (5 - i)) & 1;
  }
  for (let i = 0; i < 8; i++) {
    grid[8]![N - 8 + i] = (fmt >> (7 - i)) & 1;
  }

  const quiet = 4;
  const dim = N + quiet * 2;
  let paths = "";
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r]![c] === 1) {
        paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" role="img" aria-label="Código QR del enlace"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths}" fill="#1d1d1f"/></svg>`;
}
