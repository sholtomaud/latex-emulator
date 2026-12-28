import type { Diagnostic } from '../../diagnostics.ts';
import { countWords, flatProse } from '../sentences.ts';
import type { LintRule } from '../types.ts';

/** To a full stop with a space after it; “3.5” and “e.g.,” don't end one. */
const SENTENCE = /[^\s](?:[^.!?]|[.!?](?=[^\s”’')]))*[.!?]*/g;

/** A sentence longer than the house style allows (#62). */
export const longSentence: LintRule = {
  meta: {
    code: 'lint/long-sentence',
    severity: 'warning',
    description: 'Keep sentences within the style profile’s length.',
  },
  check(root, { style }) {
    const max = style?.sentenceWords;
    if (!max) return [];
    const out: Diagnostic[] = [];
    for (const flat of flatProse(root))
      for (const m of flat.text.matchAll(SENTENCE)) {
        const count = countWords(m[0]);
        if (count <= max) continue;
        out.push({
          range: flat.range(m.index, m.index + m[0].trimEnd().length),
          severity: this.meta.severity,
          code: this.meta.code,
          message: `This sentence has ${count} words; ${style.name || 'your style'} allows ${max}.`,
          source: 'lint',
        });
      }
    return out;
  },
};
