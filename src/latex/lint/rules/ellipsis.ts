import type { LintRule } from '../types.ts';
import { proseMatches } from '../prose-matches.ts';

/**
 * `...` sets three full stops packed tight; \ldots spaces them as an
 * ellipsis (chktex warning 11). Before a space or a letter it needs `{}`,
 * or TeX would swallow the space.
 */
export const ellipsis: LintRule = {
  meta: {
    code: 'lint/ellipsis',
    severity: 'info',
    description: 'Write \\ldots rather than three full stops.',
  },
  check(root, { source }) {
    return proseMatches(root, source, /(?<!\.)\.\.\.(?!\.)/g).map((m) => {
      const next = source[m.end] ?? '';
      const text = /[\s\p{L}\p{N}]/u.test(next) ? '\\ldots{}' : '\\ldots';
      const range = { start: m.start, end: m.end };
      return {
        range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: 'Use \\ldots for an ellipsis: “...” sets the dots too close.',
        source: 'lint' as const,
        fixes: [{ title: `Replace with ${text}`, edits: [{ range, text }] }],
      };
    });
  },
};
