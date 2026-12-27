import type { Node } from '../../ast/nodes.ts';
import type { Diagnostic } from '../../diagnostics.ts';
import { LIMIT_FUNCTIONS } from '../../math/symbols.ts';
import type { Range } from '../../source.ts';
import type { LintRule } from '../types.ts';
import { walkLists } from '../walk.ts';

const UPRIGHT = new Set([
  'mathrm',
  'text',
  'textrm',
  'textnormal',
  'operatorname',
]);

const WORD = /^[A-Za-z]{2,}$/;

/** The word a subscript is, and whether it is set as a word or as a product. */
function subscriptWord(n: Node): { word: string; upright: boolean } | null {
  if (n.kind === 'group') {
    const [only, ...rest] = n.children;
    if (!only || rest.length) return null;
    if (only.kind === 'text')
      return WORD.test(only.value)
        ? { word: only.value, upright: false }
        : null;
    return subscriptWord(only);
  }
  if (n.kind !== 'command') return null;
  if (LIMIT_FUNCTIONS[n.name]) return { word: n.name, upright: true };
  const [arg] = n.args;
  const [only, ...rest] = arg?.children ?? [];
  return UPRIGHT.has(n.name) &&
    only?.kind === 'text' &&
    !rest.length &&
    WORD.test(only.value)
    ? { word: only.value, upright: true }
    : null;
}

/**
 * A word in a subscript set two ways (#83): $x_{max}$ is x with the product
 * m·a·x for an index, $x_{\mathrm{max}}$ is x's maximum. Only words that
 * are upright somewhere are reported, since $a_{ij}$ really has two indices.
 */
export const subscriptFont: LintRule = {
  meta: {
    code: 'lint/subscript-font',
    severity: 'info',
    description: 'Set a word used as a subscript in one font throughout.',
  },
  check(root, { source }) {
    const upright = new Map<string, string>();
    const italic: { word: string; range: Range }[] = [];
    walkLists(root, (nodes) =>
      nodes.forEach((n, i) => {
        if (n.kind !== 'special' || n.char !== '_') return;
        const script = nodes.slice(i + 1).find((x) => x.kind !== 'space');
        const found = script && subscriptWord(script);
        if (!found) return;
        if (!found.upright)
          italic.push({ word: found.word, range: script.range });
        else if (!upright.has(found.word))
          upright.set(
            found.word,
            source
              .slice(script.range.start, script.range.end)
              .replace(/^\{([^]*)\}$/, '$1')
          );
      })
    );
    return italic.flatMap(({ word, range }): Diagnostic[] => {
      const form = upright.get(word);
      if (!form) return [];
      return [
        {
          range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `“${word}” is set in italics here, like a product of letters, and as ${form} elsewhere.`,
          source: 'lint',
          fixes: [
            {
              title: `Change to ${form}`,
              edits: [{ range, text: `{${form}}` }],
            },
          ],
        },
      ];
    });
  },
};
