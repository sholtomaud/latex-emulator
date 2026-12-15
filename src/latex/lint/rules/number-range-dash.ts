import type { LintRule } from '../types.ts';
import { proseMatches } from '../prose-matches.ts';

/**
 * A range of numbers takes an en dash, `--` in TeX: pages 10--15
 * (chktex warning 8). Codes with several hyphens (ISBNs, dates written
 * 2026-12-15) are not ranges and are left alone.
 */
export const numberRangeDash: LintRule = {
  meta: {
    code: 'lint/number-range-dash',
    severity: 'info',
    description: 'Use an en dash (--) between the numbers of a range.',
  },
  check(root, { source }) {
    return proseMatches(
      root,
      source,
      /(?<![\p{L}\p{N}.-])\d+-\d+(?![\p{L}\p{N}-])/gu
    ).map((m) => {
      const range = { start: m.start, end: m.end };
      return {
        range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `A range of numbers takes an en dash: ${m.text.replace('-', '--')}.`,
        source: 'lint' as const,
        fixes: [
          {
            title: 'Use an en dash (--)',
            edits: [{ range, text: m.text.replace('-', '--') }],
          },
        ],
      };
    });
  },
};
