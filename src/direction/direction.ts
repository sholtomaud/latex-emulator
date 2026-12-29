/**
 * The direction advisor (#81, ADR 0068): where work on a topic is growing or
 * crowded, where else it matters, who pays for it and where it is published.
 * It looks only when asked. Everything it touches is passed in.
 */
import { Store } from '../core/store.ts';
import { isOpen } from '../feeds/feed.ts';
import type { Feed, Opportunity } from '../feeds/feed.ts';
import type { JournalFacts } from '../feeds/journals.ts';
import { matchItems, topicWords } from '../feeds/match.ts';
import type { IndexKeys } from '../literature/indexes.ts';
import { spinOutSigns } from './spin-out.ts';
import {
  YEARS,
  byYear,
  change,
  directionOf,
  moving,
  questions,
  readGroups,
  readVenues,
  spans,
  venueQuestion,
} from './trends.ts';
import type { Asked, Direction, Group, Moving, Venue } from './trends.ts';

export interface DirectionDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  keys(): IndexKeys;
  /** The public feeds; none of them asks about the topic. */
  feed(file: string): Promise<Feed | null>;
  journals(): Promise<Map<string, JournalFacts>>;
  /** YYYY-MM-DD. */
  today(): string;
}

export interface Series {
  counts: number[];
  /** Against all of publishing; null when there are too few to tell. */
  change: number | null;
  direction: Direction;
}

export interface VenueFacts extends Venue, JournalFacts {}

export interface Findings {
  words: string[];
  /** The last complete year; the counts are the ten years to it. */
  year: number;
  papers: Series;
  preprints: Series | null;
  /** Grants that name the topic; null when OpenAlex didn't say. */
  grants: number[] | null;
  /** Narrower topics that are gaining papers, the fastest first. */
  gaining: Moving[];
  /** The largest ones that aren't. */
  crowded: Moving[];
  /** Fields the topic is used in, after the main one. */
  fields: Moving[];
  venues: VenueFacts[];
  /** Where preprints on it go. */
  servers: Venue[];
  funders: Group[];
  opportunities: Opportunity[];
  consultations: Opportunity[];
  signs: string[];
}

export interface DirectionState {
  running: boolean;
  status: string;
  findings: Findings | null;
}

/** Requests at a time: OpenAlex allows ten a second without a key. */
const AT_ONCE = 3;
const SHOWN = 6;
const VENUES = 10;

class Refused extends Error {}

export class DirectionAdvisor {
  readonly store = new Store<DirectionState>({
    running: false,
    status: '',
    findings: null,
  });
  private deps: DirectionDeps;
  private abort: AbortController | null = null;

  constructor(deps: DirectionDeps) {
    this.deps = deps;
  }

  /** Another document is open: these findings aren't about it. */
  clear() {
    this.abort?.abort();
    this.abort = null;
    this.store.setState({ running: false, status: '', findings: null });
  }

  stop() {
    if (!this.abort) return;
    this.abort.abort();
    this.abort = null;
    this.store.setState({ running: false, status: 'Stopped.' });
  }

  private async ask(url: string, signal: AbortSignal): Promise<unknown> {
    const response = await this.deps.fetch(url, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (response.status === 429)
      throw new Refused(
        'OpenAlex has answered as much as it does in a day without a key. Try tomorrow, or enter a free OpenAlex key under Find papers in References.'
      );
    if (!response.ok) throw new Error(`OpenAlex answered ${response.status}.`);
    return response.json();
  }

  async look(text: string, source: string): Promise<void> {
    const words = topicWords(text);
    if (!words.length) {
      this.store.setState({ status: 'Write a few keywords first.' });
      return;
    }
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    this.store.setState({
      running: true,
      status: 'Counting papers in OpenAlex…',
      findings: null,
    });
    let result: Partial<DirectionState>;
    try {
      const findings = await this.find(words, source, abort.signal);
      result = findings.papers.counts.some(Boolean)
        ? { findings, status: '' }
        : { status: 'No papers found on that. Try broader keywords.' };
    } catch (e) {
      const said = e instanceof Error ? e.message : '';
      result = {
        status: said.startsWith('OpenAlex')
          ? said
          : 'OpenAlex couldn’t be reached.',
      };
    }
    // Stopped, or asked again, meanwhile.
    if (this.abort !== abort) return;
    this.abort = null;
    this.store.setState({ running: false, ...result });
  }

  private async find(
    words: string[],
    source: string,
    signal: AbortSignal
  ): Promise<Findings> {
    const today = this.deps.today();
    const year = Number(today.slice(0, 4)) - 1;
    const keys = this.deps.keys();
    const left = Object.entries(questions(words, year, keys)) as [
      Asked,
      { url: string },
    ][];
    const got = new Map<Asked, Group[]>();
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let next = left.shift(); next; next = left.shift()) {
          const [name, { url }] = next;
          try {
            got.set(name, readGroups(await this.ask(url, signal)));
          } catch (e) {
            // The papers by year are the point; the rest can be missing.
            if (e instanceof Refused || name === 'years' || name === 'allYears')
              throw e;
          }
        }
      })
    );
    const groups = (name: Asked) => got.get(name) ?? [];
    const [allRecent, allBefore] = spans(byYear(groups('allYears'), year));
    const growth = allBefore ? allRecent / allBefore : 1;
    const series = (name: Asked): Series => {
      const counts = byYear(groups(name), year);
      const moved = change(...spans(counts), growth);
      return { counts, change: moved, direction: directionOf(moved) };
    };
    const topics = moving(groups('topics'), groups('topicsBefore'), growth);
    const venues = groups('venues').length
      ? await this.ask(venueQuestion(groups('venues'), keys).url, signal)
          .then((answer) => readVenues(answer, groups('venues')))
          .catch(() => [])
      : [];
    const [facts, ...feeds] = await Promise.all([
      this.deps.journals(),
      ...['grants.json', 'tenders.json', 'consultations.json'].map((f) =>
        this.deps.feed(f)
      ),
    ]);
    const matched = (from: (Feed | null)[]) =>
      matchItems(
        words,
        from.flatMap((f) => f?.items ?? []).filter((o) => isOpen(o, today))
      )
        .slice(0, SHOWN)
        .map((m) => m.item);
    return {
      words,
      year,
      papers: series('years'),
      preprints: got.has('preprints') ? series('preprints') : null,
      grants: got.has('grants') ? byYear(groups('grants'), year) : null,
      gaining: topics
        .filter((t) => directionOf(t.change) === 'growing')
        .sort((a, b) => b.change! - a.change! || b.count - a.count)
        .slice(0, SHOWN),
      crowded: topics
        .filter((t) => /steady|shrinking/.test(directionOf(t.change)))
        .slice(0, SHOWN),
      fields: moving(groups('fields'), groups('fieldsBefore'), growth)
        .slice(1)
        .filter((f) => f.change !== null)
        .slice(0, SHOWN),
      venues: venues
        .filter((v) => v.type !== 'repository')
        .slice(0, VENUES)
        .map((v) => ({
          ...v,
          ...(v.issns.map((i) => facts.get(i)).find(Boolean) ?? {
            weeks: null,
            fee: '',
          }),
        })),
      servers: venues.filter((v) => v.type === 'repository').slice(0, 3),
      funders: groups('funders').slice(0, SHOWN),
      opportunities: matched(feeds.slice(0, 2)),
      consultations: matched(feeds.slice(2)),
      signs: spinOutSigns(source),
    };
  }
}

/** The years a series covers: "2016 to 2025". */
export const yearsText = (year: number): string =>
  `${year - YEARS + 1} to ${year}`;

/** One sentence on how the topic is moving. */
export function summaryText({ papers, year }: Findings): string {
  const [recent] = spans(papers.counts);
  const found = `${recent.toLocaleString('en')} papers from ${year - 2} to ${year}.`;
  switch (papers.direction) {
    case 'growing':
      return `${found} It is growing faster than research as a whole.`;
    case 'shrinking':
      return `${found} It is growing more slowly than research as a whole, or shrinking.`;
    case 'steady':
      return `${found} It is growing about as fast as research as a whole.`;
    default:
      return `${found} That is too few to say which way it is moving.`;
  }
}
