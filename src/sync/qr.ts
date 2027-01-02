/**
 * A QR code for a short text (ISO/IEC 18004): byte mode, error correction
 * level M, versions 1 to 10 (213 bytes), written here because the app takes
 * no library for it (ADR 0103). Pure.
 */

/** Level M, by version: data codewords in each block, and check codewords. */
const BLOCKS: { data: number[]; check: number }[] = [
  { data: [16], check: 10 },
  { data: [28], check: 16 },
  { data: [44], check: 26 },
  { data: [32, 32], check: 18 },
  { data: [43, 43], check: 24 },
  { data: [27, 27, 27, 27], check: 16 },
  { data: [31, 31, 31, 31], check: 18 },
  { data: [38, 38, 39, 39], check: 22 },
  { data: [36, 36, 36, 37, 37], check: 22 },
  { data: [43, 43, 43, 43, 44], check: 26 },
];
/** Centres of the alignment patterns, by version. */
const ALIGN = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const times = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** The Reed–Solomon check codewords for a block. */
function check(data: number[], count: number): number[] {
  let poly = [1];
  for (let i = 0; i < count; i++) {
    const next = poly.map(() => 0).concat(0);
    for (const [j, c] of poly.entries()) {
      next[j] ^= c;
      next[j + 1] ^= times(c, EXP[i]);
    }
    poly = next;
  }
  const rest = [...data, ...Array.from({ length: count }, () => 0)];
  for (let i = 0; i < data.length; i++) {
    const c = rest[i];
    for (const [j, p] of poly.entries()) rest[i + j] ^= times(p, c);
  }
  return rest.slice(data.length);
}

function codewords(text: string): { version: number; words: number[] } {
  const bytes = [...new TextEncoder().encode(text)];
  const capacity = (v: number) => BLOCKS[v - 1].data.reduce((a, b) => a + b);
  const header = (v: number) => (v < 10 ? 12 : 20);
  let version = 1;
  while (header(version) + bytes.length * 8 > capacity(version) * 8)
    if (++version > BLOCKS.length)
      throw new Error('That is too long for a QR code here.');
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, header(version) - 4);
  for (const b of bytes) put(b, 8);
  const room = capacity(version) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    data.push(Number.parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity(version); pad ^= 0xec ^ 0x11)
    data.push(pad);

  const spec = BLOCKS[version - 1];
  let at = 0;
  const blocks = spec.data.map((n) => data.slice(at, (at += n)));
  const checks = blocks.map((b) => check(b, spec.check));
  const words: number[] = [];
  for (const set of [blocks, checks])
    for (let i = 0; i < Math.max(...set.map((b) => b.length)); i++)
      for (const b of set) if (i < b.length) words.push(b[i]);
  return { version, words };
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** How hard a pattern is to read: the standard's four penalties. */
function penalty(grid: boolean[][]): number {
  const n = grid.length;
  let score = 0;
  const lines = [...grid, ...grid.map((_, c) => grid.map((row) => row[c]))].map(
    (l) => l.map((v) => (v ? '1' : '0')).join('')
  );
  for (const line of lines) {
    for (const run of line.match(/1{5,}|0{5,}/g) ?? []) score += run.length - 2;
    for (const finder of ['10111010000', '00001011101'])
      for (
        let i = line.indexOf(finder);
        i >= 0;
        i = line.indexOf(finder, i + 1)
      )
        score += 40;
  }
  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (
        v === grid[r][c + 1] &&
        v === grid[r + 1][c] &&
        v === grid[r + 1][c + 1]
      )
        score += 3;
    }
  const dark = grid.flat().filter(Boolean).length;
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** The code's squares, row by row: true is dark. */
export function qrCode(text: string): boolean[][] {
  const { version, words } = codewords(text);
  const n = 17 + 4 * version;
  const grid = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => false)
  );
  const fixed = grid.map((row) => [...row]);
  const set = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    grid[r][c] = dark;
    fixed[r][c] = true;
  };

  for (const [r0, c0] of [
    [3, 3],
    [3, n - 4],
    [n - 4, 3],
  ])
    for (let dr = -4; dr <= 4; dr++)
      for (let dc = -4; dc <= 4; dc++) {
        const ring = Math.max(Math.abs(dr), Math.abs(dc));
        set(r0 + dr, c0 + dc, ring !== 2 && ring !== 4);
      }
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const centres = ALIGN[version - 1];
  const end = centres.at(-1);
  for (const r0 of centres)
    for (const c0 of centres) {
      // The three corners have finder patterns.
      if ((r0 === 6 && (c0 === 6 || c0 === end)) || (r0 === end && c0 === 6))
        continue;
      for (let dr = -2; dr <= 2; dr++)
        for (let dc = -2; dc <= 2; dc++)
          set(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      const [a, b] = [n - 11 + (i % 3), Math.floor(i / 3)];
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  const format = (mask: number) => {
    // Level M is 00.
    let rest = mask;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> i) & 1) === 1;
      // Around the first finder pattern, and split between the other two.
      if (i < 6) set(i, 8, dark);
      else if (i < 8) set(i + 1, 8, dark);
      else if (i === 8) set(8, 7, dark);
      else set(8, 14 - i, dark);
      if (i < 8) set(8, n - 1 - i, dark);
      else set(n - 15 + i, 8, dark);
    }
    set(n - 8, 8, true);
  };
  format(0);

  // The words, in two-wide columns from the right, up and down in turn.
  let i = 0;
  let up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (const c of [right, right - 1]) {
        if (fixed[r][c]) continue;
        grid[r][c] = ((words[i >> 3] ?? 0) >> (7 - (i & 7))) % 2 === 1;
        i++;
      }
    }
    up = !up;
  }

  let best: { score: number; grid: boolean[][] } | null = null;
  const plain = grid.map((row) => [...row]);
  for (const [mask, flip] of MASKS.entries()) {
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (!fixed[r][c]) grid[r][c] = plain[r][c] !== flip(r, c);
    format(mask);
    const score = penalty(grid);
    if (!best || score < best.score)
      best = { score, grid: grid.map((row) => [...row]) };
  }
  return best!.grid;
}
