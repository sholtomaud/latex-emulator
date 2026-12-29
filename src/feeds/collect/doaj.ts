/**
 * The Directory of Open Access Journals' own list, a CSV it publishes for
 * this (doaj.org/docs/journal-csv): CC BY-SA, so the feed made from it is too.
 */
import { ISSN, parseJournals } from '../journals.ts';
import type { JournalFeed } from '../journals.ts';
import type { CollectOptions } from './collect.ts';

const CSV = 'https://doaj.org/csv';
export const DOAJ_LICENCE =
  'Directory of Open Access Journals (doaj.org), CC BY-SA 4.0';
/** The list changes slowly; ask for it once a week. */
const FRESH = 7 * 86_400_000;

/** RFC 4180: quoted fields may hold commas, line ends and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  for (const m of text.matchAll(/("(?:[^"]|"")*"|[^",\r\n]*)(,|\r?\n|$)/g)) {
    const [whole, field, end] = m;
    // The match at the very end, after a final line end, holds nothing.
    if (!whole && !row.length) break;
    row.push(
      field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field
    );
    if (end === ',') continue;
    rows.push(row);
    row = [];
    if (!end) break;
  }
  return rows;
}

export function journalsFrom(csv: string): JournalFeed['journals'] {
  const [head = [], ...rows] = parseCsv(csv.replace(/^\uFEFF/, ''));
  const column = (name: RegExp) => {
    const at = head.findIndex((h) => name.test(h.trim()));
    if (at < 0) throw new Error(`has no column like ${name.source}`);
    return at;
  };
  const print = column(/^Journal ISSN\b/i);
  const online = column(/^Journal EISSN\b/i);
  const weeks = column(/^Average number of weeks between/i);
  const charges = column(/^APC$/i);
  const amount = column(/^APC amount$/i);
  return rows.flatMap((r): JournalFeed['journals'] => {
    const issns = [r[print], r[online]]
      .map((s) => (s ?? '').trim().toUpperCase())
      .filter((s) => ISSN.test(s));
    if (!issns.length) return [];
    const fee = /^no$/i.test(r[charges] ?? '')
      ? 'no fee'
      : (r[amount] ?? '').replace(/\s+/g, ' ').trim();
    return [[issns.join(' '), Math.round(Number(r[weeks])) || 0, fee]];
  });
}

/** A published journals' feed; null when it can't be read. */
export function readJournalFeed(text: string | null): JournalFeed | null {
  return text !== null && parseJournals(text).size
    ? (JSON.parse(text) as JournalFeed)
    : null;
}

/** The journals' feed; the published one when it is fresh or DOAJ fails. */
export async function collectJournals(
  previous: JournalFeed | null,
  { fetch, now }: Pick<CollectOptions, 'fetch' | 'now'>
): Promise<{ feed: JournalFeed; problem: string }> {
  if (previous && now.getTime() - Date.parse(previous.collected) < FRESH)
    return { feed: previous, problem: '' };
  try {
    const response = await fetch(CSV, {
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    const journals = journalsFrom(await response.text());
    if (!journals.length) throw new Error('gave no journals');
    return {
      feed: {
        version: 1,
        collected: now.toISOString(),
        licence: DOAJ_LICENCE,
        journals,
      },
      problem: '',
    };
  } catch (e) {
    return {
      feed: previous ?? {
        version: 1,
        collected: '',
        licence: DOAJ_LICENCE,
        journals: [],
      },
      problem: e instanceof Error ? e.message : String(e),
    };
  }
}
