/**
 * What the author writes about a section in its plan (ADR 0087): comments
 * under its heading, one to a line, which LaTeX never prints.
 *
 *     \section{Introduction}
 *     % plan: Why this matters.
 *     % plan: - the gap
 *
 * Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import type { Range } from '../latex/source.ts';
import { commentsOf } from './marked-comments.ts';

export interface PlanLine extends Range {
  text: string;
}

const PLAN = /^%+[ \t]*plan[ \t]*:[ \t]?/i;

export const planLines = (source: string): PlanLine[] =>
  commentsOf(source).flatMap(({ start, end, raw }) => {
    const m = PLAN.exec(raw);
    return m ? [{ start, end, text: raw.slice(m[0].length) }] : [];
  });

/** A note as the lines to keep: none blank at either end. */
export function noteLines(text: string): string[] {
  const lines = text.split(/\r\n?|[\n\u2028\u2029]/).map((l) => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines;
}

const comment = (line: string) => `% plan: ${line}`.trimEnd();

/** Note lines to go under a new heading. */
export const noteLatex = (lines: string[]) =>
  lines.map((l) => `\n${comment(l)}`).join('');

/**
 * The edits that make `text` the note of the section with this heading,
 * whose note is in `old` now. Lines that stay aren't touched.
 */
export function noteEdits(
  source: string,
  heading: Range,
  old: PlanLine[],
  text: string
): TextEdit[] {
  const lines = noteLines(text);
  const edits: TextEdit[] = [];
  for (const [i, { start, end, text: was }] of old.entries()) {
    if (i >= lines.length) {
      // With the line it is alone on, or the spaces before it.
      const before = /\n?[ \t]*$/.exec(source.slice(0, start))![0].length;
      edits.push({ start: start - before, end, text: '' });
    } else if (was !== lines[i])
      edits.push({ start, end, text: comment(lines[i]) });
  }
  const more = lines.slice(old.length);
  if (!more.length) return edits;
  if (old.length) {
    const { end } = old.at(-1)!;
    // In one edit with a change to the last line, which ends there.
    const last = edits.at(-1);
    if (last?.end === end) last.text += noteLatex(more);
    else edits.push({ start: end, end, text: noteLatex(more) });
    return edits;
  }
  const [head] = /^(?:\s*\\label\s*\{[^}]*\})?[ \t]*(?:%[^\n]*)?/.exec(
    source.slice(heading.end)
  )!;
  const at = heading.end + head.length;
  const alone = at >= source.length || source[at] === '\n';
  const to = alone ? at : heading.end + head.trimEnd().length;
  edits.push({
    start: to,
    end: to,
    text: noteLatex(more) + (alone ? '' : '\n'),
  });
  return edits;
}
