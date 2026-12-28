import type { Node } from '../../ast/nodes.ts';
import type { Range } from '../../source.ts';
import { SPACES } from '../../math/symbols.ts';
import type { LintRule } from '../types.ts';
import { isDistinct, quantities } from '../units.ts';
import { walkAll } from '../walk.ts';

const isSpace = (n: Node) =>
  n.kind === 'space' ||
  (n.kind === 'special' && n.char === '~') ||
  (n.kind === 'command' && SPACES[n.name] !== undefined);

/** Units after a number set as math letters: $5 kg$, which reads 5·k·g. */
function italicUnits(nodes: Node[]): { unit: string; range: Range }[] {
  const out: { unit: string; range: Range }[] = [];
  let afterNumber = false;
  for (const n of nodes) {
    if (isSpace(n)) continue;
    if (n.kind === 'text') {
      const m = /^([\d.,]*)([A-Za-z]*)$/.exec(n.value);
      if (m?.[2] && (m[1] || afterNumber) && isDistinct(m[2]))
        out.push({
          unit: m[2],
          range: { start: n.range.end - m[2].length, end: n.range.end },
        });
      afterNumber = /\d$/.test(n.value);
    } else {
      afterNumber = false;
      if (n.kind === 'group') out.push(...italicUnits(n.children));
    }
  }
  return out;
}

/**
 * A unit in math italics (#83; SI brochure 5.2: unit symbols are upright).
 * Reported only where the document sets the same unit upright elsewhere,
 * since $2 mm$ could be a product.
 */
export const unitFont: LintRule = {
  meta: {
    code: 'lint/unit-font',
    severity: 'info',
    description: 'Set units upright, as in $5\\,\\mathrm{kg}$.',
  },
  check(root) {
    const italic: { unit: string; range: Range }[] = [];
    walkAll(root, (n) => {
      if (n.kind === 'math' || (n.kind === 'environment' && n.mathMode))
        italic.push(...italicUnits(n.children));
    });
    if (!italic.length) return [];
    const at = new Set(italic.map((i) => i.range.start));
    const upright = new Set(
      quantities(root).flatMap(({ flat, unit }) =>
        unit.tokens
          .filter((t) => !at.has(flat.range(t.start, t.end).start))
          .map((t) => t.form)
      )
    );
    return italic
      .filter((i) => upright.has(i.unit))
      .map(({ unit, range }) => ({
        range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `“${unit}” is set in italics here, like a product of letters, and upright elsewhere.`,
        source: 'lint' as const,
        fixes: [
          {
            title: `Change to \\mathrm{${unit}}`,
            edits: [{ range, text: `\\mathrm{${unit}}` }],
          },
        ],
      }));
  },
};
