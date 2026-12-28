import type { Diagnostic } from '../../diagnostics.ts';
import type { Range } from '../../source.ts';
import { documentSections } from '../../sections.ts';
import { countWords, flatProse } from '../sentences.ts';
import type { LintRule } from '../types.ts';

/** More em dashes in a section than the house style allows (#62). */
export const emDashes: LintRule = {
  meta: {
    code: 'lint/em-dashes',
    severity: 'warning',
    description: 'Use em dashes no more often than the style profile allows.',
  },
  check(root, { source, style }) {
    const max = style?.emDashes ?? null;
    if (max === null) return [];
    const flat = flatProse(root);
    return documentSections(root, source).flatMap(({ range }): Diagnostic[] => {
      let words = 0;
      const dashes: Range[] = [];
      for (const f of flat) {
        const { start } = f.range(0, 1);
        if (start < range.start || start >= range.end) continue;
        words += countWords(f.text);
        for (const m of f.text.matchAll(/---|—/g))
          dashes.push(f.range(m.index, m.index + m[0].length));
      }
      // A short section may have as many as 1,000 words may.
      const allowed = Math.floor((max * Math.max(words, 1000)) / 1000);
      if (dashes.length <= allowed) return [];
      return [
        {
          range: dashes[allowed],
          severity: this.meta.severity,
          code: this.meta.code,
          message: `This section has ${dashes.length} em ${dashes.length === 1 ? 'dash' : 'dashes'} in ${words} words; ${style!.name || 'your style'} allows ${allowed}.`,
          source: 'lint',
        },
      ];
    });
  },
};
