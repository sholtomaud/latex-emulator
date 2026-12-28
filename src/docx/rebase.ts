/**
 * Edits made to one text, brought to a later one (ADR 0045): the author may
 * have gone on writing while the co-author had the Word file. Pure.
 */
import { replaceText } from '../changes/changes.ts';
import type { TextEdit } from '../changes/changes.ts';
import { diffLists, diffWords } from '../changes/diff.ts';
import type { Range } from '../latex/source.ts';

/** The edits that turn `a` into `b`: by line, then by word in those. */
export function textEdits(a: string, b: string): TextEdit[] {
  const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const [x, y] = [lines(a), lines(b)];
  const hunks = diffLists(x, y);
  if (!hunks) return diffWords(a, b);
  const at = [0];
  for (const l of x) at.push(at.at(-1)! + l.length);
  return hunks.flatMap((h) => {
    const start = at[h.a[0]];
    return diffWords(a.slice(start, at[h.a[1]]), y.slice(...h.b).join('')).map(
      (e) => ({ ...e, start: e.start + start, end: e.end + start })
    );
  });
}

const overlap = (a: Range, b: Range) =>
  (a.start < b.end && b.start < a.end) ||
  // At the same place, or inside, when one of them only inserts.
  ((a.start === a.end || b.start === b.end) &&
    a.start <= b.end &&
    b.start <= a.end &&
    (a.start === b.start || (a.start < b.end && b.start < a.end)));

const grow = (r: Range, by: Range): Range => ({
  start: Math.min(r.start, by.start),
  end: Math.max(r.end, by.end),
});

export class Rebase {
  private base: string;
  /** What the author changed since the base. */
  private mine: TextEdit[];
  /** What the co-author changed. */
  private theirs: TextEdit[];

  constructor(base: string, current: string, theirs: TextEdit[]) {
    this.base = base;
    this.mine = textEdits(base, current);
    this.theirs = theirs;
  }

  /** The place in the current text; what replaced it, if it is gone. */
  range(r: Range): Range {
    let { start, end } = r;
    for (const m of this.mine) {
      const delta = m.text.length - (m.end - m.start);
      if (m.end <= r.start) start += delta;
      else if (m.start < r.start) start += m.start - r.start;
      if (m.end <= r.start || (m.end <= r.end && m.start < r.end)) end += delta;
      else if (m.start < r.end) end += m.start + m.text.length - r.end;
    }
    return { start, end: Math.max(start, end) };
  }

  /** The edit in the current text; or it is there already; or both changed it. */
  edit(e: TextEdit): TextEdit | 'there' | 'conflict' {
    let r: Range = { start: e.start, end: e.end };
    const hits = () => this.mine.filter((m) => overlap(m, r));
    if (!hits().length) return { ...this.range(e), text: e.text };
    for (;;) {
      const next = [...hits(), ...this.theirs.filter((t) => overlap(t, r))]
        .map((h): Range => h)
        .reduce(grow, r);
      if (next.start === r.start && next.end === r.end) break;
      r = next;
    }
    const inside = (list: TextEdit[]) =>
      replaceText(
        this.base.slice(r.start, r.end),
        list
          .filter((h) => r.start <= h.start && h.end <= r.end)
          .map((h) => ({
            ...h,
            start: h.start - r.start,
            end: h.end - r.start,
          }))
      );
    return inside(this.mine) === inside(this.theirs) ? 'there' : 'conflict';
  }
}
