import type { RootNode } from '../latex/ast/nodes.ts';
import { parse } from '../latex/parser/parser.ts';
import { number } from '../submission/finding.ts';
import { statedLimits, underHeading } from '../submission/limits.ts';

/**
 * How long the author wants the document to be (#240). It is a comment under
 * \begin{document}, as a limit is (ADR 0049), so it goes where the text goes
 * and LaTeX ignores it:
 *
 *     \begin{document}
 *     % goal: 3,000 words
 *
 * A limit in words stands in for it. Passing a goal is no fault; passing a
 * limit is. Pure.
 */
export interface WordGoal {
  words: number;
  kind: 'goal' | 'limit';
}

/** After \begin{document}, or the start of a text that has none. */
function placeOf(root: RootNode): number {
  const doc = root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  return doc ? doc.range.start + '\\begin{document}'.length : 0;
}

export function wordGoal(source: string, root: RootNode): WordGoal | null {
  const at = placeOf(root);
  for (const kind of ['goal', 'limit'] as const) {
    const words = statedLimits(source, at, kind)?.maxWords;
    if (words) return { words, kind };
  }
  return null;
}

/** The edit that sets the goal, or removes it (null); null: none is needed. */
export function goalEdit(
  source: string,
  words: number | null
): { start: number; end: number; text: string } | null {
  const at = placeOf(parse(source).root);
  const comments = underHeading(source, at);
  const stated =
    /(\r?\n|^)?[ \t]*%\s*goal:[^\n]*?(\d[\d,]*(?:\.\d+)?)\s*words?\b[^\r\n]*/i.exec(
      comments.text
    );
  if (stated) {
    const start = comments.start + stated.index;
    if (words !== null) {
      const digits = start + stated[0].lastIndexOf(stated[2]);
      const text = number(words);
      return stated[2] === text
        ? null
        : { start: digits, end: digits + stated[2].length, text };
    }
    let end = start + stated[0].length;
    // At the very start, its line break is the one after it.
    if (start === 0) end += /^\r?\n/.exec(source.slice(end))?.[0].length ?? 0;
    return { start, end, text: '' };
  }
  if (words === null) return null;
  const comment = `% goal: ${number(words)} words`;
  if (at === 0) return { start: 0, end: 0, text: `${comment}\n` };
  const alone = /^[ \t]*(\r?\n|$)/.test(source.slice(at));
  return { start: at, end: at, text: `\n${comment}${alone ? '' : '\n'}` };
}
