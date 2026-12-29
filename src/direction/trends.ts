/**
 * How a topic is moving (#81, ADR 0068), counted in OpenAlex: papers by
 * year, by narrower topic, by field and by journal, and grants by year. Pure:
 * requests are made elsewhere. Every answer is untrusted.
 */
import { list, obj } from '../feeds/feed.ts';
import type { IndexKeys } from '../literature/indexes.ts';
import { plainText, webUrl } from '../literature/paper.ts';

const API = 'https://api.openalex.org';
/** Years in each of the two spans compared, and shown in the chart. */
export const SPAN = 3;
export const YEARS = 10;
/** Phrases searched at most: more is slower to answer (their rate limits). */
const MOST_PHRASES = 5;
/** Fewer papers than this say nothing about growth. */
export const ENOUGH = 15;
/** A change in share smaller than this is "steady". */
const STEADY = 0.15;

/** `"soil carbon" OR peat`: any of the keywords, whole phrases quoted. */
export const searchOf = (words: string[]): string =>
  words
    .slice(0, MOST_PHRASES)
    .map((w) =>
      w
        .replace(/["()~*?]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .map((w) => `"${w}"`)
    .join(' OR ');

export interface Group {
  /** An OpenAlex id without its address, or a year. */
  key: string;
  name: string;
  count: number;
}

const between = (from: number, to: number, field = 'publication_year') =>
  `${field}:>${from - 1},${field}:<${to + 1}`;

export interface Question {
  url: string;
}

function ask(
  path: string,
  params: Record<string, string>,
  { openAlexKey }: IndexKeys
): Question {
  return {
    url: `${API}/${path}?${new URLSearchParams({
      ...params,
      ...(openAlexKey ? { api_key: openAlexKey } : {}),
    })}`,
  };
}

/** What is asked for one look. `year` is the last complete one. */
export function questions(words: string[], year: number, keys: IndexKeys) {
  const search = { 'search.title_and_abstract': searchOf(words) };
  const all = between(year - YEARS + 1, year);
  const recent = between(year - SPAN + 1, year);
  const before = between(year - 2 * SPAN + 1, year - SPAN);
  const works = (filter: string, by: string, topic = true) =>
    ask(
      'works',
      { ...(topic ? search : {}), filter, group_by: by, per_page: '200' },
      keys
    );
  return {
    years: works(all, 'publication_year'),
    allYears: works(all, 'publication_year', false),
    preprints: works(`${all},type:preprint`, 'publication_year'),
    topics: works(recent, 'primary_topic.id'),
    topicsBefore: works(before, 'primary_topic.id'),
    fields: works(recent, 'primary_topic.field.id'),
    fieldsBefore: works(before, 'primary_topic.field.id'),
    venues: works(recent, 'primary_location.source.id'),
    funders: works(recent, 'funders.id'),
    grants: ask(
      'awards',
      {
        search: searchOf(words),
        filter: between(year - YEARS + 1, year, 'start_year'),
        group_by: 'start_year',
        per_page: '200',
      },
      keys
    ),
  };
}
export type Asked = keyof ReturnType<typeof questions>;

/** The groups of an answer, largest first. */
export function readGroups(answer: unknown): Group[] {
  return list(obj(answer).group_by)
    .map((g) => {
      const v = obj(g);
      return {
        key: String(v.key ?? '').replace(/^https?:\/\/openalex\.org\//, ''),
        name: plainText(v.key_display_name),
        count: typeof v.count === 'number' ? v.count : 0,
      };
    })
    .filter((g) => g.key && g.key !== 'unknown' && g.count > 0)
    .sort((a, b) => b.count - a.count);
}

export type Direction = 'growing' | 'steady' | 'shrinking' | 'unclear';

/**
 * How a count moved between the two spans, after taking out how much all of
 * publishing grew: 0.4 is 40% more of all papers. Null for too few to tell.
 */
export function change(
  recent: number,
  before: number,
  growth: number
): number | null {
  if (recent + before < ENOUGH || growth <= 0) return null;
  // Something new has no "before" to divide by.
  return before ? recent / before / growth - 1 : Infinity;
}

export const directionOf = (c: number | null): Direction =>
  c === null
    ? 'unclear'
    : c > STEADY
      ? 'growing'
      : c < -STEADY
        ? 'shrinking'
        : 'steady';

/** "+40%", "−12%", "new", or ''. */
export const changeText = (c: number | null): string =>
  c === null
    ? ''
    : c === Infinity
      ? 'new'
      : `${c < 0 ? '−' : '+'}${Math.abs(Math.round(c * 100))}%`;

/** A count for each year, those without any included. */
export function byYear(groups: Group[], year: number): number[] {
  const counts = new Map(groups.map((g) => [g.key, g.count]));
  return Array.from(
    { length: YEARS },
    (_, i) => counts.get(String(year - YEARS + 1 + i)) ?? 0
  );
}

const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
/** What the last span and the one before it add up to. */
export const spans = (counts: number[]): [recent: number, before: number] => [
  sum(counts.slice(-SPAN)),
  sum(counts.slice(-2 * SPAN, -SPAN)),
];

export interface Moving extends Group {
  change: number | null;
}

/** Each group of the last span, and how it moved since the one before. */
export function moving(
  recent: Group[],
  before: Group[],
  growth: number
): Moving[] {
  const was = new Map(before.map((g) => [g.key, g.count]));
  return recent.map((g) => ({
    ...g,
    change: change(g.count, was.get(g.key) ?? 0, growth),
  }));
}

export interface Venue {
  id: string;
  name: string;
  /** Papers on the topic in the last span. */
  papers: number;
  /** 'journal', 'repository', 'conference'… */
  type: string;
  url: string;
  issns: string[];
  openAccess: boolean;
  /** Its list price for open access, in US dollars. */
  apc: number | null;
  /** Citations per paper over two years: what an impact factor counts. */
  citedness: number | null;
  publisher: string;
}

/** Venues asked about, at most. */
const VENUES = 20;

export const venueQuestion = (venues: Group[], keys: IndexKeys): Question =>
  ask(
    'sources',
    {
      filter: `ids.openalex:${venues
        .slice(0, VENUES)
        .map((v) => v.key)
        .join('|')}`,
      per_page: String(VENUES),
      select:
        'id,display_name,type,homepage_url,issn,is_oa,apc_usd,summary_stats,host_organization_name',
    },
    keys
  );

export function readVenues(answer: unknown, groups: Group[]): Venue[] {
  const papers = new Map(groups.map((g) => [g.key, g.count]));
  const number = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : null);
  return list(obj(answer).results)
    .map(obj)
    .map((s) => {
      const id = String(s.id ?? '').replace(/^.*\//, '');
      return {
        id,
        name: plainText(s.display_name),
        papers: papers.get(id) ?? 0,
        type: plainText(s.type),
        url: webUrl(s.homepage_url),
        issns: list(s.issn).map(plainText).filter(Boolean),
        openAccess: s.is_oa === true,
        apc: number(s.apc_usd),
        citedness: number(obj(s.summary_stats)['2yr_mean_citedness']),
        publisher: plainText(s.host_organization_name),
      };
    })
    .filter((v) => v.name && v.papers)
    .sort((a, b) => b.papers - a.papers);
}

/** The papers behind a number, on OpenAlex's own site. */
export function evidenceUrl(
  words: string[],
  year: number,
  narrower = ''
): string {
  const filter = [
    `title_and_abstract.search:${searchOf(words)}`,
    `publication_year:${year - SPAN + 1}-${year}`,
    narrower,
  ]
    .filter(Boolean)
    .join(',');
  return `https://openalex.org/works?${new URLSearchParams({ filter })}`;
}
