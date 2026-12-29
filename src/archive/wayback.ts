/**
 * The Wayback Machine, from a web page (ADR 0061). Looking up a copy and
 * asking whether a page still answers can be done here. Saving one can't:
 * web.archive.org refuses requests from other sites, so the author opens
 * its own Save Page Now. Pure; the fetch is passed in.
 */
import { waybackUrl } from './links.ts';

export const ARCHIVE = 'https://archive.org';

export interface ArchiveDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  signal?: AbortSignal;
}

export interface Copy {
  /** Its address in the Wayback Machine. */
  url: string;
  /** When it was made (UTC). */
  at: number;
}

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

/** An answer from archive.org, as JSON. Nothing but the address is sent. */
export async function ask(deps: ArchiveDeps, url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await deps.fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: deps.signal,
    });
  } catch (cause) {
    if (deps.signal?.aborted) throw cause;
    throw new Error('Couldn’t reach archive.org. Try again later.', { cause });
  }
  if (res.status === 429)
    throw new Error(
      'archive.org is getting too many requests. Wait a minute and try again.'
    );
  if (!res.ok)
    throw new Error(`archive.org couldn’t answer (status ${res.status}).`);
  return res.json().catch(() => {
    throw new Error('archive.org’s answer can’t be read.');
  });
}

/** "20261228093005" in UTC, or NaN. */
export function stampTime(stamp: string): number {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(stamp);
  if (!m) return NaN;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

/** "2026-12-28" */
export const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);

/**
 * The page's latest copy, or null. The availability API gives the copy
 * closest to a time: https://archive.org/help/wayback_api.php
 */
export async function findCopy(
  deps: ArchiveDeps,
  url: string,
  now: number
): Promise<Copy | null> {
  const timestamp = new Date(now).toISOString().replace(/\D/g, '').slice(0, 14);
  const answer = await ask(
    deps,
    `${ARCHIVE}/wayback/available?${new URLSearchParams({ url, timestamp })}`
  );
  const closest = obj(obj(obj(answer).archived_snapshots).closest);
  const copy = waybackUrl(String(closest.url ?? ''));
  const at = stampTime(String(closest.timestamp ?? ''));
  return closest.available === true && copy && !Number.isNaN(at)
    ? { url: copy, at }
    : null;
}

/** 'gone' only when it surely is: many sites turn robots away. */
export type Life = 'answers' | 'gone' | 'unknown';

/**
 * Does the page still answer? A browser can't ask other sites, so the
 * Internet Archive's reference checker does (github.com/dpriskorn/iari).
 * It is a research service: when it fails, nothing is known.
 */
export async function checkLife(deps: ArchiveDeps, url: string): Promise<Life> {
  let answer: Record<string, unknown>;
  try {
    answer = obj(
      await ask(
        deps,
        `${ARCHIVE}/services/context/iari/v2/check-url?${new URLSearchParams({ url })}`
      )
    );
  } catch (e) {
    if (deps.signal?.aborted) throw e;
    return 'unknown';
  }
  if (answer.dns_record_found === false) return 'gone';
  // Its second checker is the more reliable one, says its documentation.
  const said = [answer.testdeadlink_status_code, answer.status_code].map(
    Number
  );
  if (said.some((s) => s >= 200 && s < 400)) return 'answers';
  return said.some((s) => s === 404 || s === 410) ? 'gone' : 'unknown';
}

/** Save Page Now, for the author to open. */
export const saveAddress = (url: string) =>
  `https://web.archive.org/save/${url}`;
/** Every copy of the page there is. */
export const copiesAddress = (url: string) =>
  `https://web.archive.org/web/*/${url}`;
