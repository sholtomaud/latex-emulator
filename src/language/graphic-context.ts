/**
 * Is the cursor in the file name of an \includegraphics? Like citeContextAt,
 * it reads the parser's AST, which tolerates a brace still open. Pure.
 */
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { findCommandAt } from './cite-context.ts';

export interface GraphicContext {
  /** The part of the name before the cursor. */
  prefix: string;
  /** The whole name (what a completion replaces). */
  replace: Range;
}

export function graphicContextAt(
  text: string,
  offset: number
): GraphicContext | null {
  const command = findCommandAt(
    parse(text).root.children,
    offset,
    (name) => name === 'includegraphics'
  );
  const arg = command?.args.filter((a) => !a.optional).at(-1);
  if (!arg || text[arg.range.start] !== '{') return null;
  const start = arg.range.start + 1;
  if (offset < start || offset > arg.range.end) return null;
  const rest = /^[^}\n]*/.exec(text.slice(start))![0];
  const end = start + rest.length;
  if (offset > end) return null;
  return { prefix: text.slice(start, offset), replace: { start, end } };
}
