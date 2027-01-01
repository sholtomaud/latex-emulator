/**
 * The spending limit on check-ins (ADR 0096): tokens a month, set by the
 * author. The most a request could use is taken from it before sending, and
 * what it didn't use is given back after, so the limit holds even if the page
 * is closed on the way. Pure.
 */
export interface Ledger {
  /** Tokens a month; 0: never ask. */
  limit: number;
  /** The month counted, as 2027-01, in the author's time. */
  month: string;
  used: number;
}

export const DEFAULT_LIMIT = 100_000;

const monthOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;

/** The count starts again in a new month. */
export const current = (l: Ledger, now: Date): Ledger =>
  l.month === monthOf(now) ? l : { ...l, month: monthOf(now), used: 0 };

const isCount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/**
 * The remembered ledger. None yet: the default limit. One that can't be read
 * allows nothing, rather than forgetting what was spent or a lower limit.
 */
export function parseLedger(text: string | null, now: Date): Ledger {
  const fresh = { limit: DEFAULT_LIMIT, month: monthOf(now), used: 0 };
  if (text === null) return fresh;
  let v: Partial<Ledger> | null = null;
  try {
    v = JSON.parse(text) as Partial<Ledger> | null;
  } catch {
    // Said below.
  }
  if (
    !v ||
    !isCount(v.limit) ||
    !isCount(v.used) ||
    typeof v.month !== 'string'
  )
    return { ...fresh, limit: 0 };
  return current({ limit: v.limit, month: v.month, used: v.used }, now);
}

/** Take `tokens` from the limit, or null when they don't fit. */
export function reserve(l: Ledger, tokens: number, now: Date): Ledger | null {
  const c = current(l, now);
  return c.used + tokens > c.limit ? null : { ...c, used: c.used + tokens };
}

/**
 * Put right a reservation, once the provider has said what was used. In
 * another month than it was made (`month`), there is nothing to put right.
 */
export const settle = (
  l: Ledger,
  reserved: number,
  used: number,
  month: string
): Ledger =>
  l.month === month ? { ...l, used: Math.max(0, l.used - reserved + used) } : l;

/**
 * The most tokens a request can use: a token is at least one byte of text,
 * and a reply stops at its cap.
 */
export const mostTokens = (texts: string[], replyCap: number) =>
  texts.reduce((n, t) => n + new TextEncoder().encode(t).length, 100) +
  replyCap;

/** When the count starts again. */
export const resetsOn = (now: Date) =>
  new Date(now.getFullYear(), now.getMonth() + 1, 1);

/** “1,200 of 100,000 tokens used. Starts again on 1 February.” */
export function budgetLine(l: Ledger, now: Date): string {
  const c = current(l, now);
  if (!c.limit) return 'The limit is 0: check-ins ask no model.';
  const n = (x: number) => x.toLocaleString('en');
  const day = resetsOn(now).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
  });
  return `${n(c.used)} of ${n(c.limit)} tokens used. Starts again on ${day}.`;
}
