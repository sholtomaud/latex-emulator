import type { LintRule } from '../types.ts';
import { possibleSums, ratingSummaries } from '../ratings.ts';
import type { RatingSummary } from '../ratings.ts';

/** Above this n, some whole numbers give nearly any standard deviation. */
const MAX_N = 1000;

/**
 * Whether whole numbers with this mean can have this standard deviation.
 * Their squares add up to a whole number, which is odd exactly when their
 * sum is. Both divisors, n − 1 and n, are allowed.
 */
function possible(
  s: RatingSummary,
  deviation: { value: number; places: number }
) {
  const half = 0.5 * 10 ** -deviation.places;
  const low = Math.max(0, deviation.value - half) ** 2;
  const high = (deviation.value + half) ** 2;
  return possibleSums(s).some((sum) =>
    [s.n - 1, s.n].some((divisor) => {
      const least = (sum * sum) / s.n;
      const from = Math.ceil(least + low * divisor - 1e-6);
      const to = Math.floor(least + high * divisor + 1e-6);
      return to > from || (to === from && (to - sum) % 2 === 0);
    })
  );
}

/**
 * The GRIMMER test (Anaya 2016, doi:10.7287/peerj.preprints.2400v1; Allard
 * 2018's analytic form; #61): GRIM's idea for the standard deviation. A
 * mean that fails GRIM is reported there.
 */
export const grimmer: LintRule = {
  meta: {
    code: 'lint/grimmer',
    severity: 'info',
    description:
      'The standard deviation of whole-number scores must be possible for their mean and sample size.',
  },
  check(root) {
    return ratingSummaries(root).flatMap((s) => {
      const { mean, deviation, n } = s;
      if (!deviation || n < 2 || n > MAX_N || !possibleSums(s).length)
        return [];
      if (possible(s, deviation)) return [];
      return [
        {
          range: deviation.range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `${n} whole-number scores that average ${mean.text} can’t have a standard deviation of ${deviation.text}. Ignore this if each score is itself an average of several items.`,
          source: 'lint' as const,
        },
      ];
    });
  },
};
