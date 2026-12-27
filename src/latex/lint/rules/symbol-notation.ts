import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { formulas, type MathSymbol } from '../math-symbols.ts';

/** Two ways to write a vector: an arrow or bold type. */
const VECTOR: Record<string, string> = {
  vec: 'an arrow',
  overrightarrow: 'an arrow',
  mathbf: 'bold',
  boldsymbol: 'bold',
  bm: 'bold',
};

/** Letters with a second form of the same name. */
const VARIANTS = new Map([
  ['\\varepsilon', '\\epsilon'],
  ['\\varphi', '\\phi'],
  ['\\vartheta', '\\theta'],
]);

/** What the symbol is, and which of its two notations this is. */
function notation(s: MathSymbol): { of: string; as: string } | null {
  const style = s.wrappers.map((w) => VECTOR[w]).find(Boolean);
  if (style) return { of: `vector ${s.name}`, as: style };
  const base = VARIANTS.get(s.name);
  if (base) return { of: base, as: 'variant' };
  if ([...VARIANTS.values()].includes(s.name))
    return { of: s.name, as: 'plain' };
  return null;
}

/**
 * One thing written two ways (#83): $\vec{x}$ and $\mathbf{x}$, or
 * $\epsilon$ and $\varepsilon$. Reported once for each symbol, where the
 * second notation first appears.
 */
export const symbolNotation: LintRule = {
  meta: {
    code: 'lint/symbol-notation',
    severity: 'info',
    description: 'Write one symbol one way: not both \\vec{x} and \\mathbf{x}.',
  },
  check(root, { source }) {
    const first = new Map<string, { as: string; text: string }>();
    const reported = new Set<string>();
    const out: Diagnostic[] = [];
    for (const { events } of formulas(root))
      for (const s of events) {
        const n = s.kind === 'symbol' ? notation(s) : null;
        if (s.kind !== 'symbol' || !n) continue;
        const text = source.slice(s.outer.start, s.outer.end);
        const seen = first.get(n.of);
        if (!seen) first.set(n.of, { as: n.as, text });
        else if (seen.as !== n.as && !reported.has(n.of)) {
          reported.add(n.of);
          out.push({
            range: s.outer,
            severity: this.meta.severity,
            code: this.meta.code,
            message: `This is written ${seen.text} above and ${text} here. If they are the same thing, write it one way.`,
            source: 'lint',
          });
        }
      }
    return out;
  },
};
