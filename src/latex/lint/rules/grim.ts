import type { LintRule } from '../types.ts';
import { possibleSums, ratingSummaries } from '../ratings.ts';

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
    return ratingSummaries(root)
      .filter((s) => !possibleSums(s).length)
      .map(({ mean, n }) => {
        const below = Math.floor(mean.value * n + 1e-9);
        const nearest = [below / n, (below + 1) / n]
          .map((x) => x.toFixed(mean.places))
          .join(' or ');
        return {
          range: mean.range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `${n} whole-number scores can’t average ${mean.text}; the nearest means are ${nearest}. Ignore this if each score is itself an average of several items.`,
          source: 'lint' as const,
        };
      });
  },
};
