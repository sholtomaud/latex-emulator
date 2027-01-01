import type { CheckInState } from './check-in-controller.ts';

/** What the panel says of the last check-in (ADR 0096). Pure. */
export function checkInLine(
  { asking, problem, advice, askedAt }: CheckInState,
  now: Date
): string {
  if (asking) return 'Checking in…';
  if (problem) return `Check-in: ${problem}`;
  if (!advice || askedAt === null) return '';
  const at = new Date(askedAt);
  const when =
    at.toDateString() === now.toDateString()
      ? at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `Checked in ${when}${advice.note ? `: ${advice.note}` : ''}`;
}
