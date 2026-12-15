import type { LintRule } from '../types.ts';
import { proseMatches } from '../prose-matches.ts';

/**
 * TeX's quotes are `` and '' (chktex warning 18): a straight " prints a
 * closing quote at both ends. A quote at the start of a paragraph, or after
 * a space or an opening bracket, opens.
 */
export const straightQuote: LintRule = {
  meta: {
    code: 'lint/straight-quote',
    severity: 'warning',
    description: "Write `` and '' for double quotes, not \".",
  },
  check(root, { source }) {
    return proseMatches(root, source, /"/g).map((m) => {
      const before = source.slice(0, m.start).at(-1) ?? '';
      const opens = before === '' || /[\s([{]/.test(before);
      const text = opens ? '``' : "''";
      const range = { start: m.start, end: m.end };
      return {
        range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `Use ${text} for ${opens ? 'an opening' : 'a closing'} quote: " prints ” at both ends.`,
        source: 'lint' as const,
        fixes: [{ title: `Replace with ${text}`, edits: [{ range, text }] }],
      };
    });
  },
};
