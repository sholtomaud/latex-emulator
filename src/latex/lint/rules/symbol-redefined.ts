import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { mathEvents } from '../math-symbols.ts';
import { proseRuns, type ProseRun } from '../prose.ts';

const SAYS = /^\s+(?:denotes|represents|stands\s+for)\s+([^.,;:()]+)/;
/** “is the” defines only after “where”; elsewhere it describes. */
const IS = /^\s+is\s+(the\s+[^.,;:()]+)/;
const WHERE = /\bwhere\b[^.]*$/i;

/** Where the thing's name ends and more about it begins. */
const CLAUSE = /\s+(?:that|which|when|if|where|and|for|in|at|with|we)\s[^]*$/;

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

/** What the text right after the formula at `i` says it is. */
function meaning(run: ProseRun, i: number, source: string): string | null {
  let j = i + 1;
  while (run[j]?.kind === 'text' || run[j]?.kind === 'space') j++;
  if (j === i + 1) return null;
  const after = source.slice(run[i].range.end, run[j - 1].range.end);
  const before = source.slice(run[0].range.start, run[i].range.start);
  const m = SAYS.exec(after) ?? (WHERE.test(before) ? IS.exec(after) : null);
  return m && `${m[1]} `.replace(CLAUSE, '').replace(/\s+/g, ' ').trim();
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
    for (const run of proseRuns(root))
      run.forEach((n, i) => {
        if (n.kind !== 'math' || n.display) return;
        const main = mathEvents(n.children).filter(
          (e) => e.kind !== 'symbol' || !e.script
        );
        if (main.length !== 1 || main[0].kind !== 'symbol') return;
        const phrase = meaning(run, i, source);
        const words = meaningWords(phrase ?? '');
        if (!phrase || !words.size) return;
        const key = n.source.replace(/\s+/g, '');
        const seen = first.get(key);
        if (!seen) return void first.set(key, { phrase, words });
        if ([...words].some((w) => seen.words.has(w))) return;
        out.push({
          range: n.range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `$${key}$ is “${seen.phrase}” above and “${phrase}” here. Use another symbol for one of them.`,
          source: 'lint',
        });
      });
    return out.sort((a, b) => a.range.start - b.range.start);
  },
};
