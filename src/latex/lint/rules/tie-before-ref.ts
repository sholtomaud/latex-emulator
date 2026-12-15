import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { proseRuns } from '../prose.ts';

/**
 * A reference shouldn't start a line: `Figure~\ref{a}`, `results~\citep{k}`
 * (LaTeX's own advice, chktex warning 2). Textual citations (\citet,
 * \citeauthor) are words of the sentence and are left alone.
 */
const TIED = new Set([
  'ref',
  'eqref',
  'pageref',
  'cite',
  'citep',
  'citealp',
  'citenum',
]);

export const tieBeforeRef: LintRule = {
  meta: {
    code: 'lint/tie-before-ref',
    severity: 'info',
    description:
      'Put a tie (~) before \\ref, \\eqref, \\pageref and parenthetical citations so they don’t start a line.',
  },
  check(root) {
    const out: Diagnostic[] = [];
    for (const run of proseRuns(root))
      for (let i = 1; i + 1 < run.length; i++) {
        const [prev, space, next] = [run[i - 1], run[i], run[i + 1]];
        if (space.kind !== 'space' || next.kind !== 'command') continue;
        if (!TIED.has(next.name) || next.star) continue;
        if (!['text', 'math', 'group'].includes(prev.kind)) continue;
        out.push({
          range: space.range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `Use a tie (~) before \\${next.name} so the reference can’t start a new line.`,
          source: 'lint',
          fixes: [
            {
              title: `Replace the space with ~`,
              edits: [{ range: space.range, text: '~' }],
            },
          ],
        });
      }
    return out;
  },
};
