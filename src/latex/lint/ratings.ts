import type { RootNode } from '../ast/nodes.ts';
import type { Range } from '../source.ts';
import { INTEGER, decimals, flatDocument, toNumber } from './flat-text.ts';

/** The document has rating scales, whose scores are whole numbers. */
const RATINGS =
  /\bLikert\b|\b(?:\d+|five|six|seven|nine|ten)[-\s]point\s+(?:\w+\s+)?scale/i;

const MEAN = /(?<!\p{L})M\s*=\s*(\d+\.\d+)/du;
const DEVIATION = /(?<!\p{L})SD\s*=\s*(\d*\.\d+)/du;
const SIZE = new RegExp(String.raw`(?<!\p{L})[nN]\s*=\s*(${INTEGER})`, 'u');

export interface Reported {
  text: string;
  value: number;
  places: number;
  range: Range;
}

/** “(M = 3.47, SD = 1.02, n = 25)”. */
export interface RatingSummary {
  mean: Reported;
  deviation: Reported | null;
  n: number;
}

/**
 * The means of whole-number scores that the text reports with their sample
 * size, in one parenthesis. None unless the document mentions rating
 * scales: other data need not be whole numbers.
 */
export function ratingSummaries(root: RootNode): RatingSummary[] {
  const flat = flatDocument(root);
  if (!flat.some((f) => RATINGS.test(f.text))) return [];
  const out: RatingSummary[] = [];
  for (const f of flat)
    for (const group of f.text.matchAll(/\([^()]*\)/g)) {
      const read = (pattern: RegExp): Reported | null => {
        const m = pattern.exec(group[0]);
        if (!m) return null;
        const [start, end] = m.indices![1]!;
        return {
          text: m[1],
          value: Number(m[1]),
          places: decimals(m[1]),
          range: f.range(group.index + start, group.index + end),
        };
      };
      const mean = read(MEAN);
      const n = toNumber(SIZE.exec(group[0])?.[1] ?? '0');
      if (mean && n > 0) out.push({ mean, deviation: read(DEVIATION), n });
    }
  return out;
}

/** The whole-number sums whose mean of `n` rounds to the one reported. */
export function possibleSums({ mean, n }: RatingSummary): number[] {
  const half = 0.5 * 10 ** -mean.places + 1e-9;
  const out: number[] = [];
  for (
    let sum = Math.ceil((mean.value - half) * n);
    sum <= (mean.value + half) * n;
    sum++
  )
    out.push(sum);
  return out;
}
