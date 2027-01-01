/**
 * The comments in the LaTeX that the plan reads (ADR 0086): TODOs, which
 * it shows under their section. Pure.
 */
import { tokenize } from '../latex/lexer/lexer.ts';
import type { Range } from '../latex/source.ts';

/** From its `%` to the end of its line. */
export interface Todo extends Range {
  marker: 'TODO' | 'FIXME';
  text: string;
}

/** In capitals, or in any case with a colon: "% todo lists" is prose. */
const TODO =
  /^%+[ \t]*(?:(TODO|FIXME)\b(?:\([^)]*\))?[ \t]*:?|([Tt]odo|[Ff]ixme)(?:\([^)]*\))?[ \t]*:)/;

/** The document's comments, each without its line's end; none in code. */
export function commentsOf(source: string): (Range & { raw: string })[] {
  const out: (Range & { raw: string })[] = [];
  for (const { type, value, range } of tokenize(source)) {
    if (
      type === 'command' &&
      value === 'end' &&
      source.startsWith('{document}', range.end)
    )
      break;
    if (type !== 'comment') continue;
    const raw = source.slice(range.start, range.end).split('\n')[0].trimEnd();
    out.push({ start: range.start, end: range.start + raw.length, raw });
  }
  return out;
}

export function todoComments(source: string): Todo[] {
  return commentsOf(source).flatMap(({ start, end, raw }) => {
    const m = TODO.exec(raw);
    if (!m) return [];
    const marker = (m[1] ?? m[2]).toUpperCase() as Todo['marker'];
    return [{ marker, text: raw.slice(m[0].length).trim(), start, end }];
  });
}

/**
 * On its own line: a TODO, a limit (ADR 0049), a word goal (#240) or a
 * note (ADR 0087).
 */
const MARKED =
  /\s*%+[ \t]*(?:(?:TODO|FIXME)\b|(?:[Tt]odo|[Ff]ixme|[Ll]imit|[Gg]oal|[Pp]lan|PLAN)[ \t]*:)[^\n]*/y;

/**
 * Where the text that ends at `end` ends with its comments: the rest of its
 * line, and the marked ones under it. A section put after it goes there.
 */
export function afterMarked(source: string, end: number): number {
  let at = end;
  const line = /[ \t]*%[^\n]*/y;
  line.lastIndex = at;
  if (line.test(source)) at = line.lastIndex;
  for (;;) {
    MARKED.lastIndex = at;
    if (!MARKED.test(source)) return at;
    at = MARKED.lastIndex;
  }
}
