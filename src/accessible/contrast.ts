/**
 * Colours in a figure that are hard to tell from its background (ADR 0046):
 * WCAG 2.2 asks 3:1 of the parts of a graphic (1.4.11). Pure: pixels in.
 */

export type Rgb = [number, number, number];

export interface FaintColour {
  colour: string;
  background: string;
  /** To one decimal, rounded down so 2.96 isn't shown as 3. */
  ratio: number;
}

const MIN_RATIO = 3;
/** Fewer of the drawn pixels than this: an edge or noise, not a colour. */
const MIN_SHARE = 0.02;
/** Drawings are mostly a few flat colours; photographs aren't. */
const FLAT = 0.6;
const MAX_COLOURS = 12;

const linear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
/** WCAG's relative luminance. */
export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const hex = (c: Rgb) =>
  `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/**
 * The faint colours in RGBA pixels, most used first; null for a photograph,
 * which this can't judge. Greys are left out: grid lines are meant to be
 * faint, and can't be told from pale text here.
 */
export function faintColours(
  data: Uint8ClampedArray | Uint8Array
): FaintColour[] | null {
  const counts = new Map<number, number>();
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    // Transparent is the page's white.
    const a = data[i + 3] / 255;
    const over = (v: number) => Math.round(v * a + 255 * (1 - a));
    const key =
      (over(data[i]) << 16) | (over(data[i + 1]) << 8) | over(data[i + 2]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return [];
  const top = ranked.slice(0, MAX_COLOURS).reduce((n, [, c]) => n + c, 0);
  if (top < FLAT * total) return null;
  const rgb = (key: number): Rgb => [key >> 16, (key >> 8) & 255, key & 255];
  const [back, backCount] = ranked[0];
  const drawn = total - backCount;
  const out: FaintColour[] = [];
  for (const [key, count] of ranked.slice(1)) {
    if (count < MIN_SHARE * drawn) break;
    const c = rgb(key);
    if (Math.max(...c) - Math.min(...c) < 24) continue;
    const ratio = contrastRatio(c, rgb(back));
    if (ratio < MIN_RATIO)
      out.push({
        colour: hex(c),
        background: hex(rgb(back)),
        ratio: Math.floor(ratio * 10) / 10,
      });
  }
  return out;
}
