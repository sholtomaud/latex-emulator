import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { walkAll } from '../walk.ts';

/**
 * `$$…$$` is plain TeX: in LaTeX it gets the spacing above and below wrong
 * and ignores fleqn (l2tabu). \[…\] is LaTeX's display.
 */
export const displayDollars: LintRule = {
  meta: {
    code: 'lint/display-dollars',
    severity: 'info',
    description: 'Write \\[…\\] for displayed math, not $$…$$.',
  },
  check(root, { source }) {
    const out: Diagnostic[] = [];
    walkAll(root, (n) => {
      if (n.kind !== 'math' || n.delimiter !== '$$') return;
      const { start, end } = n.range;
      const closed = end - start >= 4 && source.slice(end - 2, end) === '$$';
      out.push({
        range: n.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: 'Use \\[…\\] for displayed math: $$…$$ is plain TeX.',
        source: 'lint',
        ...(closed
          ? {
              fixes: [
                {
                  title: 'Replace with \\[…\\]',
                  edits: [
                    { range: { start, end: start + 2 }, text: '\\[' },
                    { range: { start: end - 2, end }, text: '\\]' },
                  ],
                },
              ],
            }
          : {}),
      });
    });
    return out;
  },
};
