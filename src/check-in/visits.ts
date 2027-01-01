/**
 * What has changed since the author was last here (ADR 0096). Worked out on
 * this computer, whether or not a model may be asked. Pure.
 */
import { progress, progressLines } from './progress.ts';
import type { Snapshot } from './progress.ts';

interface Seen {
  at: number;
  seen: Snapshot;
}

export interface Visits {
  /** As it was when the visit before this one ended; null: the first visit. */
  before: Seen | null;
  latest: Seen;
}

/** After this long without a change or a look, it is another visit, in ms. */
export const AWAY = 4 * 60 * 60_000;

/** The document looked at now. */
export const visited = (
  v: Visits | undefined,
  at: number,
  seen: Snapshot
): Visits => ({
  before: !v ? null : at - v.latest.at > AWAY ? v.latest : v.before,
  latest: { at, seen },
});

const day = (at: Date) =>
  at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

/** “Since 3 January: 220 words added · 2 settled”; '' when nothing changed. */
export function sinceLine({ before, latest }: Visits): string {
  const lines = before ? progressLines(progress(before.seen, latest.seen)) : [];
  if (!lines.length) return '';
  const then = new Date(before!.at);
  const when =
    day(then) === day(new Date(latest.at))
      ? then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      : day(then);
  return `Since ${when}: ${lines.join(' · ')}`;
}
