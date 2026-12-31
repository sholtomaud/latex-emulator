/**
 * Where dictated text goes in the source, and with which spaces. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import { escapeProse } from '../convert/symbols.ts';

const BEGIN = '\\begin{document}';
const END = '\\end{document}';

/**
 * The edit that puts `text` at the cursor. A cursor outside the document's
 * body, as when it has just been opened, stands for the end of the text.
 */
export function placeText(
  source: string,
  caret: number,
  text: string,
  join = false
): TextEdit {
  const latex = escapeProse(text);
  const begin = source.indexOf(BEGIN);
  const last = source.lastIndexOf(END);
  const end = last < 0 ? source.length : last;
  if (begin >= 0 && (caret < begin + BEGIN.length || caret > end)) {
    const at = source.slice(0, end).trimEnd().length;
    const rest = /^\s*\n/.test(source.slice(at)) ? '' : '\n';
    return { start: at, end: at, text: `\n\n${latex}${rest}` };
  }
  const before = source.slice(0, caret);
  const space = !join && /[^\s([{~`]$/.test(before);
  const after = /^[\p{L}\p{N}\\$]/u.test(source.slice(caret));
  return {
    start: caret,
    end: caret,
    text: `${space ? ' ' : ''}${latex}${after ? ' ' : ''}`,
  };
}
