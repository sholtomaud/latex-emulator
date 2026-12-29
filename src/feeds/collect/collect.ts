/**
 * Collecting the public feeds (ADR 0068). Runs in GitHub Actions, never in
 * the app. Pure: fetch, the clock and the pause between requests are passed
 * in; scripts/collect-feeds.ts does the file I/O.
 */
import { plainText } from '../../literature/paper.ts';
import { isOpen } from '../feed.ts';
import type { Feed, FeedSource, Opportunity } from '../feed.ts';

export interface Collecting {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Waits between requests, so a source isn't hurried. */
  pause: (ms: number) => Promise<void>;
  /** YYYY-MM-DD. */
  today: string;
  /** What the last published feed had from this source. */
  previous: Opportunity[];
  /** When that was read; '' the first time. */
  since: string;
}

/** What a source gives; the collector knows when it was first seen. */
export type Found = Omit<Opportunity, 'added'>;

export interface Source {
  id: string;
  name: string;
  url: string;
  licence: string;
  collect(run: Collecting): Promise<Found[]>;
}

/** How often a source that says "later" is tried again, and how long after. */
const RETRIES = 3;
const MOST_WAIT = 120;

/**
 * An answer as JSON. A source that says it is busy is given the time it asks
 * for; any other refusal fails, with the start of what it said.
 */
export async function askJson(
  { fetch, pause }: Collecting,
  url: string,
  init: RequestInit = {}
): Promise<unknown> {
  for (let tries = 1; ; tries++) {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(60_000),
    });
    if (response.ok) return response.json();
    const busy = response.status === 429 || response.status === 503;
    if (!busy || tries > RETRIES) {
      const said = plainText(await response.text()).slice(0, 200);
      throw new Error(`answered ${response.status} ${said}`.trim());
    }
    const wait = Number(response.headers.get('retry-after')) || 10;
    await pause(Math.min(wait, MOST_WAIT) * 1000);
  }
}

export const postJson = (run: Collecting, url: string, body: unknown) =>
  askJson(run, url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** HTML in which a tag often stands for the space between two words. */
export const htmlText = (value: unknown) =>
  plainText(
    String(value ?? '').replace(/<\/?(?:br|p|li|ul|div|h\d)\b[^>]*>/gi, ' ')
  );

const SUMMARY = 600;
/** Cut at a word, so a feed stays small enough to load whole. */
export function shorten(text: string, most = SUMMARY): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), most / 2)).trimEnd()}…`;
}

/** A source read this recently isn't asked again: every merge deploys. */
const FRESH = 20 * 3600_000;

export interface CollectOptions {
  fetch: Collecting['fetch'];
  pause: Collecting['pause'];
  now: Date;
}

/**
 * One feed from its sources. A source that fails, or suddenly has nothing,
 * keeps what the last published feed had from it, and the feed says so.
 */
export async function collectFeed(
  sources: Source[],
  previous: Feed | null,
  { fetch, pause, now }: CollectOptions
): Promise<Feed> {
  const today = now.toISOString().slice(0, 10);
  const items: Opportunity[] = [];
  const read: FeedSource[] = [];
  for (const { collect, ...about } of sources) {
    const old = (previous?.items ?? []).filter((o) =>
      o.id.startsWith(`${about.id}:`)
    );
    const was = previous?.sources.find((s) => s.id === about.id);
    const since = was?.collected ?? '';
    let kept = old;
    let problem = '';
    if (now.getTime() - Date.parse(since) < FRESH) {
      items.push(...old.filter((o) => isOpen(o, today)));
      read.push({ ...about, collected: since, problem });
      continue;
    }
    try {
      const found = await collect({
        fetch,
        pause,
        today,
        previous: old,
        since,
      });
      if (!found.length) throw new Error('gave no entries');
      const added = new Map(old.map((o) => [o.id, o.added]));
      kept = [...new Map(found.map((o) => [o.id, o])).values()].map((o) => ({
        ...o,
        added: added.get(o.id) || today,
      }));
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
    items.push(...kept.filter((o) => isOpen(o, today)));
    read.push({
      ...about,
      collected: problem ? since : now.toISOString(),
      problem,
    });
  }
  // Undated ones last; a steady order keeps one day's file like the next.
  const key = (o: Opportunity) => `${o.closes || '9999'} ${o.id}`;
  items.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return { version: 1, collected: now.toISOString(), sources: read, items };
}
