import type { MathNode, RootNode } from '../ast/nodes.ts';
import { mathEvents } from './math-symbols.ts';
import { proseRuns, type ProseRun } from './prose.ts';

/** What the text says a symbol is. */
export interface Definition {
  /** The formula without spaces: the symbol as written. */
  symbol: string;
  /** Its letter or command, without fonts, accents and indices. */
  name: string;
  node: MathNode;
  /** “the mass of the body”: LaTeX, on one line. */
  phrase: string;
  /** The source after the phrase or the symbol, where a unit may be: “ (kg)”. */
  rest: string;
  /** Said in so many words (“denotes”, “where … is the”), so it can conflict. */
  explicit: boolean;
  /** Not cut short by a formula or a command in the middle of it. */
  complete: boolean;
}

const SAYS = /^\s+(?:denotes|represents|stands\s+for)\s+([^.,;:()]+)/;
/** “is the” defines only after “where”; elsewhere it describes. */
const IS = /^\s+is\s+(the\s+[^.,;:()]+)/;
const WHERE = /\bwhere\b[^.]*$/i;
/** “let $m$ be the mass”, “the mass $m$”: good enough for a table. */
const BE = /^\s+be\s+((?:the|an?)\s+[^.,;:()]+)/;
const LET = /\blet\s*$/i;
const NAMED = /(?:^|[\s(])the\s+((?:[\p{L}-]+\s+){1,4})$/u;

/** Where the thing's name ends and more about it begins. */
const CLAUSE = /\s+(?:that|which|when|if|where|and|for|in|at|with|we)\s[^]*$/;

const REST = 80;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** What the text right around the formula at `i` says it is. */
function meaning(run: ProseRun, i: number, source: string) {
  let j = i + 1;
  while (run[j]?.kind === 'text' || run[j]?.kind === 'space') j++;
  const from = run[i].range.end;
  const after = source.slice(from, run[j - 1].range.end);
  // Up to the last thing that isn't plain text, such as another formula.
  const before = source.slice(run[0].range.start, run[i].range.start);
  const said = SAYS.exec(after) ?? (WHERE.test(before) ? IS.exec(after) : null);
  const loose = said ?? (LET.test(before) ? BE.exec(after) : null);
  if (loose) {
    const phrase = `${loose[1]} `.replace(CLAUSE, '');
    const used = loose[0].length - loose[1].length + phrase.trimEnd().length;
    return {
      phrase: oneLine(phrase),
      rest: source.slice(from + used, from + used + REST),
      explicit: !!said,
      complete: used < after.trimEnd().length || j === run.length,
    };
  }
  const named = NAMED.exec(before);
  return named
    ? {
        phrase: `the ${oneLine(named[1])}`,
        rest: source.slice(from, from + REST),
        explicit: false,
        complete: true,
      }
    : null;
}

const cache = new WeakMap<RootNode, Definition[]>();

/** Every definition of a single symbol, in the order of the text. */
export function definitions(root: RootNode, source: string): Definition[] {
  const known = cache.get(root);
  if (known) return known;
  const out: Definition[] = [];
  for (const run of proseRuns(root))
    run.forEach((n, i) => {
      if (n.kind !== 'math' || n.display) return;
      const main = mathEvents(n.children).filter(
        (e) => e.kind !== 'symbol' || !e.script
      );
      if (main.length !== 1 || main[0].kind !== 'symbol') return;
      const found = meaning(run, i, source);
      if (found)
        out.push({
          symbol: n.source.replace(/\s+/g, ''),
          name: main[0].name,
          node: n,
          ...found,
        });
    });
  out.sort((a, b) => a.node.range.start - b.node.range.start);
  cache.set(root, out);
  return out;
}
