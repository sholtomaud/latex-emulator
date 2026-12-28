import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { definitions } from '../definitions.ts';

/** Words that say nothing about which thing it is. */
const EMPTY = new Set(
  `the a an of its our their this each all per number total value size count
   amount`.split(/\s+/)
);

function meaningWords(phrase: string): Set<string> {
  const words = phrase.toLowerCase().match(/[\p{L}-]+/gu) ?? [];
  return new Set(
    words.filter((w) => !EMPTY.has(w)).map((w) => w.replace(/s$/, ''))
  );
}

/**
 * One symbol defined as two things (#83): “$m$ denotes the mass” and later
 * “where $m$ is the number of samples”. Only explicit definitions are
 * compared, and they conflict only when they share no word that matters.
 */
export const symbolRedefined: LintRule = {
  meta: {
    code: 'lint/symbol-redefined',
    severity: 'info',
    description: 'One symbol should stand for one thing.',
  },
  check(root, { source }) {
    const first = new Map<string, { phrase: string; words: Set<string> }>();
    const out: Diagnostic[] = [];
    for (const { symbol, phrase, node, explicit } of definitions(
      root,
      source
    )) {
      const words = meaningWords(phrase);
      if (!explicit || !words.size) continue;
      const seen = first.get(symbol);
      if (!seen) {
        first.set(symbol, { phrase, words });
        continue;
      }
      if ([...words].some((w) => seen.words.has(w))) continue;
      out.push({
        range: node.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `$${symbol}$ is “${seen.phrase}” above and “${phrase}” here. Use another symbol for one of them.`,
        source: 'lint',
      });
    }
    return out;
  },
};
