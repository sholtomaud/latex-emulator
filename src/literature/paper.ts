/**
 * A paper found in the open scholarly indexes (ADR 0057), and joining what
 * several of them say about the same one. Pure; no DOM.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { indexLibrary } from '../references/cite-index.ts';
import { decodeEntities } from '../references/csl.ts';
import { parseReferenceInput } from '../references/input.ts';
import { asciiFold } from '../references/keys.ts';

export interface PaperAuthor {
  /** "Ann Lee" */
  name: string;
  /** 0000-0001-2345-6789 */
  orcid?: string;
  institution?: string;
}

/** Text fields are plain text, '' when unknown. */
export interface Paper {
  title: string;
  authors: PaperAuthor[];
  year: string;
  venue: string;
  /** Bare (10.…/…). */
  doi: string;
  url: string;
  /** Where a free copy is. */
  openAccess: string;
  abstract: string;
  citations: number | null;
  retracted: boolean;
  /** What it is when not an article or a book: 'preprint', 'dataset'. */
  kind?: string;
  /** The indexes that have it. */
  sources: string[];
}

/** An index's text (JATS or HTML tags, entities, odd spacing) as plain text. */
export function plainText(value: unknown): string {
  return typeof value === 'string'
    ? decodeEntities(value.replace(/<\/?[a-z][^<>]*>/gi, ''))
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

const lastName = (a: PaperAuthor) => a.name.split(/\s+/).at(-1) ?? '';

/** "Lee", "Lee and Kim", "Lee et al." */
export function shortNames(authors: PaperAuthor[]): string {
  const names = authors.map(lastName).filter(Boolean);
  return names.length > 2 ? `${names[0]} et al.` : names.join(' and ');
}

/** `url` when it is a web address, else ''. Indexes are untrusted. */
export function webUrl(url: unknown): string {
  try {
    const u = new URL(String(url));
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

/** Where to read about a paper: its DOI, else its page. */
export const paperLink = (p: Paper): string =>
  p.doi
    ? `https://doi.org/${p.doi.split('/').map(encodeURIComponent).join('/')}`
    : webUrl(p.url);

/** A title to compare: letters and digits only. */
export const bareTitle = (s: string): string =>
  asciiFold(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

const isPreprintDoi = (doi: string) => doi.startsWith('10.48550/');

/** The same work: one DOI, or one title and first author (a preprint). */
function sameWork(a: Paper, b: Paper): boolean {
  if (a.doi && a.doi.toLowerCase() === b.doi.toLowerCase()) return true;
  if (bareTitle(a.title) !== bareTitle(b.title)) return false;
  // Two published DOIs are two works (two editorials called "Introduction").
  if (a.doi && b.doi && !isPreprintDoi(a.doi) && !isPreprintDoi(b.doi))
    return false;
  const [x, y] = [a, b].map((p) =>
    p.authors.length ? bareTitle(lastName(p.authors[0])) : ''
  );
  return !x || !y || x === y;
}

function join(a: Paper, b: Paper): Paper {
  const counts = [a.citations, b.citations].filter((n) => n !== null);
  // Prefer the published article's DOI to its preprint's.
  const preprint = isPreprintDoi(a.doi) && !!b.doi;
  const kind = a.kind === b.kind ? a.kind : undefined;
  return {
    ...(kind ? { kind } : {}),
    title: a.title,
    authors: a.authors.length ? a.authors : b.authors,
    year: (preprint ? b.year : a.year) || a.year || b.year,
    venue: (preprint ? b.venue : a.venue) || a.venue || b.venue,
    doi: (preprint ? b.doi : a.doi) || b.doi,
    url: a.url || b.url,
    openAccess: a.openAccess || b.openAccess,
    abstract: a.abstract || b.abstract,
    citations: counts.length ? Math.max(...counts) : null,
    retracted: a.retracted || b.retracted,
    sources: [...new Set([...a.sources, ...b.sources])],
  };
}

/** Reciprocal rank fusion's usual constant. */
const K = 60;

/**
 * Several ranked lists as one, each work once. Works high in a list, or in
 * several, come first (reciprocal rank fusion): the indexes' own scores
 * can't be compared.
 */
export function mergePapers(lists: Paper[][]): Paper[] {
  const found: { paper: Paper; score: number }[] = [];
  for (const list of lists)
    list.forEach((paper, i) => {
      const score = 1 / (K + i);
      const known = found.find((f) => sameWork(f.paper, paper));
      if (known) {
        known.paper = join(known.paper, paper);
        known.score += score;
      } else found.push({ paper, score });
    });
  return found.sort((a, b) => b.score - a.score).map((f) => f.paper);
}

/** The library's key for a paper: same DOI, or same title and year; or ''. */
export function libraryKeyOf(
  sources: Record<string, string>,
  paper: Paper
): string {
  const doi = paper.doi.toLowerCase();
  if (doi)
    for (const source of Object.values(sources))
      for (const e of parseBibCached(source).entries) {
        const has = parseReferenceInput(e.fields.get('doi') ?? '');
        if (has.kind === 'doi' && has.doi.toLowerCase() === doi) return e.key;
      }
  const title = bareTitle(paper.title);
  return (
    indexLibrary(sources).find(
      (e) => bareTitle(e.title) === title && e.year === paper.year
    )?.key ?? ''
  );
}
