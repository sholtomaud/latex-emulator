import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import {
  INTEGER,
  decimals,
  flatDocument,
  halfUnit,
  toNumber,
} from '../flat-text.ts';

/** The document has rating scales, whose scores are whole numbers. */
const RATINGS =
  /\bLikert\b|\b(?:\d+|five|six|seven|nine|ten)[-\s]point\s+(?:\w+\s+)?scale/i;

const MEAN = /(?<!\p{L})M\s*=\s*(\d+\.\d+)/du;
const SIZE = new RegExp(String.raw`(?<!\p{L})[nN]\s*=\s*(${INTEGER})`, 'u');

/**
 * The GRIM test (Brown & Heathers 2017, doi:10.1177/1948550616673876; #61):
 * the mean of n whole numbers is a multiple of 1/n, so with n = 25 no mean
 * rounds to 3.47. It holds only for whole-number data, so only results in a
 * document about rating scales are checked, and only where n is small
 * enough for some means to be impossible.
 */
export const grim: LintRule = {
  meta: {
    code: 'lint/grim',
    severity: 'info',
    description:
      'The mean of whole-number scores must be possible for its sample size.',
  },
  check(root) {
    const flat = flatDocument(root);
    if (!flat.some((f) => RATINGS.test(f.text))) return [];
    const out: Diagnostic[] = [];
    for (const f of flat)
      for (const group of f.text.matchAll(/\([^()]*\)/g)) {
        const mean = MEAN.exec(group[0]);
        const size = SIZE.exec(group[0]);
        if (!mean || !size) continue;
        const places = decimals(mean[1]);
        const n = toNumber(size[1]);
        if (n === 0 || n >= 10 ** places) continue;
        const below = Math.floor(Number(mean[1]) * n + 1e-9);
        const nearest = [below / n, (below + 1) / n];
        if (
          nearest.some(
            (x) => Math.abs(x - Number(mean[1])) <= halfUnit(places) + 1e-9
          )
        )
          continue;
        const [start, end] = mean.indices![1]!;
        out.push({
          range: f.range(group.index + start, group.index + end),
          severity: this.meta.severity,
          code: this.meta.code,
          message: `${n} whole-number scores can’t average ${mean[1]}; the nearest means are ${nearest.map((x) => x.toFixed(places)).join(' or ')}. Ignore this if each score is itself an average of several items.`,
          source: 'lint',
        });
      }
    return out;
  },
};
