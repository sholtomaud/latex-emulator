/**
 * What the review margin and the marked page show (ADRs 0035 and 0043):
 * open comments and tracked changes as places in the source. Pure.
 */
import type { Change } from '../changes/changes.ts';
import type { PageMark } from '../render/page-marks.ts';
import { isOnChange } from './threads.ts';
import type { Thread } from './threads.ts';

/** Open, and its text is still there; a tracked change shows its own. */
export const isShown = (t: Thread) =>
  t.status === 'open' && t.anchor.end > t.anchor.start && !isOnChange(t);

/** A mark, and whose card it goes with. */
export interface ReviewMark extends PageMark {
  thread?: string;
  group?: string;
}

const MAX_TITLE = 200;

/** Every mark, in no particular order. */
export function reviewMarks(
  comments: { threads: Thread[]; focus: string | null },
  changes: { changes: Change[]; focus: string | null }
): ReviewMark[] {
  const marks: ReviewMark[] = comments.threads.filter(isShown).map((t) => ({
    kind: 'comment',
    start: t.anchor.start,
    end: t.anchor.end,
    focused: !changes.focus && t.id === comments.focus,
    thread: t.id,
  }));
  for (const c of changes.changes) {
    const focused = c.group === changes.focus;
    if (c.end > c.start)
      marks.push({
        kind: 'inserted',
        start: c.start,
        end: c.end,
        focused,
        group: c.group,
      });
    if (c.old) {
      const old = c.old.replace(/\s+/g, ' ');
      const cut = old.length > MAX_TITLE;
      marks.push({
        kind: 'deleted',
        start: c.start,
        end: c.start,
        focused,
        title: `Deleted: ${cut ? `${old.slice(0, MAX_TITLE - 1)}…` : old}`,
        group: c.group,
      });
    }
  }
  return marks;
}

/** The mark at a place in the source: the shortest one there. */
export function markAt(marks: ReviewMark[], at: number): ReviewMark | null {
  let best: ReviewMark | null = null;
  for (const m of marks)
    if (
      m.start <= at &&
      at <= m.end &&
      (!best || m.end - m.start < best.end - best.start)
    )
      best = m;
  return best;
}
