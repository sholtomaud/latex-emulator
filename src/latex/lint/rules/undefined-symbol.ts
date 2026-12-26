import type { Node, RootNode } from '../../ast/nodes.ts';
import type { LintRule } from '../types.ts';
import {
  formulas,
  mathEvents,
  type MathEvent,
  type MathSymbol,
} from '../math-symbols.ts';
import { proseMatches } from '../prose-matches.ts';
import { walkAll } from '../walk.ts';

/** Constants and operators that need no introduction. */
const KNOWN = ['e', 'i', 'd', '\\pi', '\\delta', '\\Delta'];

const DEFINES_COMMAND = new Set([
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareMathOperator',
]);

/** Split a display into its rows. */
function rowsOf(events: MathEvent[]): MathEvent[][] {
  const rows: MathEvent[][] = [[]];
  for (const e of events)
    if (e.kind === 'row') rows.push([]);
    else rows.at(-1)!.push(e);
  return rows;
}

/** Symbols the display itself defines or binds. */
function bound(events: MathEvent[]): MathSymbol[] {
  const out: MathSymbol[] = [];
  for (const row of rowsOf(events)) {
    // The left side: y in y = …, and f and x in f(x) = ….
    const relation = row.findIndex((e) => e.kind === 'relation');
    row.forEach((e, i) => {
      if (e.kind !== 'symbol') return;
      const before = row[i - 1];
      if (
        i < relation ||
        // An index: \sum_{i=1}, x_i, \max_\theta.
        e.script === '_' ||
        // The variable of dx or \forall x.
        (before?.kind === 'symbol' && before.name === 'd') ||
        (before?.kind === 'text' && before.value === 'd') ||
        (before?.kind === 'command' && /^(forall|exists)$/.test(before.value))
      )
        out.push(e);
    });
  }
  return out;
}

const symbols = (events: MathEvent[]) =>
  events.filter((e): e is MathSymbol => e.kind === 'symbol');

/** Every symbol the text, or an equation's own left side, introduces. */
function introduced(root: RootNode, source: string): Set<string> {
  const names = new Set(KNOWN);
  const add = (list: MathSymbol[]) => list.forEach((s) => names.add(s.name));
  for (const f of formulas(root)) {
    const explains = f.events.some(
      (e) => e.kind === 'text' && /\p{L}{2,}\s|\s\p{L}{2,}/u.test(e.value)
    );
    add(!f.display || explains ? symbols(f.events) : bound(f.events));
  }
  // “where m is the mass”, without the dollars. “a” and “I” are words.
  for (const m of proseMatches(
    root,
    source,
    /(?<![\p{L}\p{N}])[b-zB-HJ-Z](?![\p{L}\p{N}])/gu
  ))
    names.add(m.text);
  // A macro may be how the text writes it.
  walkAll(root, (n: Node) => {
    if (n.kind === 'command' && DEFINES_COMMAND.has(n.name))
      for (const a of n.args) add(symbols(mathEvents(a.children)));
  });
  return names;
}

/**
 * A symbol that appears only in displayed equations (#83): the text never
 * mentions it, so nothing can have said what it is. Symbols are compared
 * without fonts, accents and indices, and one on the left of a relation
 * counts as defined there, so what is left is certain.
 */
export const undefinedSymbol: LintRule = {
  meta: {
    code: 'lint/undefined-symbol',
    severity: 'info',
    description: 'The text should introduce every symbol its equations use.',
  },
  check(root, { source }) {
    const known = introduced(root, source);
    return formulas(root)
      .filter((f) => f.display)
      .flatMap((f) => rowsOf(f.events))
      .filter((row) => row.some((e) => e.kind === 'relation'))
      .flatMap(symbols)
      .filter((s) => {
        if (s.script || known.has(s.name)) return false;
        known.add(s.name);
        return true;
      })
      .map((s) => ({
        range: s.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `The text never says what $${s.name}$ is. Introduce it, for example with “where $${s.name}$ is …”.`,
        source: 'lint' as const,
      }));
  },
};
