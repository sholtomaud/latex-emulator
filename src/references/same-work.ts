/**
 * Are two .bib entries the same work (ADR 0100)? Their keys can't say: an
 * index, Zotero and the author each make their own. Cautious, because the
 * answer stops a reference being added: when it isn't sure, they are two
 * works. Pure; no DOM.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { parseBib } from '../latex/bibtex/bib-parser.ts';
import type { BibEntry, ParsedBib } from '../latex/bibtex/bib-parser.ts';
import { formatName, numNames } from '../latex/bibtex/names.ts';
import { plain } from './cite-index.ts';
import { parseReferenceInput } from './input.ts';
import { asciiFold } from './keys.ts';

/** What tells works apart, ready to compare; '' where the entry says nothing. */
interface Work {
  type: string;
  doi: string;
  /** Without https://, www. and a last slash. */
  url: string;
  title: string;
  /** Last names. */
  authors: string[];
  /** The list ends with "and others". */
  more: boolean;
  year: string;
  /** Its journal, book or publisher. */
  where: string;
  volume: string;
  page: string;
  edition: string;
}

/** Letters and digits only. */
export const bare = (s: string) =>
  asciiFold(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** Two titles of one work: the same, or one with a subtitle more. */
export function sameTitle(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)].sort((p, q) => p.length - q.length);
  if (!x) return true; // Nothing to compare.
  if (x === y || (x.length > 15 && y.includes(x))) return true;
  // Publishers write dashes, symbols and spellings their own way.
  const words = (s: string) =>
    new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const [p, q] = [words(a), words(b)];
  const shared = [...p].filter((w) => q.has(w)).length;
  return shared / Math.max(1, new Set([...p, ...q]).size) >= 0.6;
}

/** A title without its subtitle. */
export const mainTitle = (s: string) => bare(s.split(/[:?]|\s-+\s/)[0]);

const SAME_TYPE: Record<string, string> = {
  conference: 'inproceedings',
  online: 'misc',
  electronic: 'misc',
  www: 'misc',
};

const ARXIV = /^(?:arxiv:)?([a-z-]+(?:\.[a-z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i;

function doiOf(get: (name: string) => string): string {
  const arxiv = ARXIV.exec(get('eprint'));
  for (const s of [
    get('doi'),
    arxiv ? `arXiv:${arxiv[1]}` : '',
    get('url') || get('howpublished'),
  ]) {
    const read = parseReferenceInput(s);
    if (read.kind === 'doi') return read.doi.toLowerCase();
  }
  return '';
}

export function workOf({ type, fields }: Pick<BibEntry, 'type' | 'fields'>) {
  const get = (name: string) => plain(fields.get(name) ?? '');
  const names = fields.get('author') || fields.get('editor') || '';
  const authors = names
    ? Array.from({ length: numNames(names) }, (_, i) =>
        bare(formatName(names, i + 1, '{ll}'))
      )
    : [];
  const more = authors.at(-1) === 'others';
  const url = parseReferenceInput(fields.get('url') ?? '');
  const work: Work = {
    type: SAME_TYPE[type] ?? type,
    doi: doiOf(get),
    url:
      url.kind === 'url'
        ? get('url')
            .replace(/^https?:\/\/(www\.)?/i, '')
            .replace(/\/$/, '')
        : '',
    title: get('title'),
    authors: more ? authors.slice(0, -1) : authors,
    more,
    year: /\d{4}/.exec(get('year') || get('date'))?.[0] ?? '',
    where: bare(
      get('journal') ||
        get('journaltitle') ||
        get('booktitle') ||
        get('publisher')
    ),
    volume: bare(get('volume')),
    page: /\w+/.exec(get('pages'))?.[0] ?? '',
    edition: bare(get('edition')),
  };
  return work;
}

/** The same, or one is the other without its subtitle, as Zotero may have it. */
function equalTitles(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)];
  return !!x && (x === y || x === mainTitle(b) || y === mainTitle(a));
}

function sameAuthors(a: Work, b: Work): boolean {
  const n = Math.min(a.authors.length, b.authors.length);
  if (a.authors.length !== b.authors.length)
    // "Lee and others" can be Lee, Kim and Park; not the other way round.
    if (!n || !(a.authors.length < b.authors.length ? a : b).more) return false;
  return a.authors.slice(0, n).every((name, i) => name === b.authors[i]);
}

const differ = (a: string, b: string) => !!a && !!b && a !== b;

/** Surely the same work. */
export function sameWork(a: Work, b: Work): boolean {
  if (a.doi && b.doi)
    // A chapter is often given its whole book's DOI.
    return a.doi === b.doi && sameTitle(a.title, b.title);
  // A web page saved without its title has only its address.
  if (!a.title || !b.title) return !!a.url && a.url === b.url;
  return (
    equalTitles(a.title, b.title) &&
    a.type === b.type &&
    a.year === b.year &&
    sameAuthors(a, b) &&
    // Two notices nobody signed can share a title.
    (a.authors.length > 0 || a.where === b.where) &&
    !differ(a.volume, b.volume) &&
    !differ(a.page, b.page) &&
    !differ(a.edition, b.edition)
  );
}

/**
 * Perhaps the same work, if someone says so: a preprint and its article, or
 * one with the wrong year. Never two titles, or two first authors.
 */
export const maybeSameWork = (a: Work, b: Work): boolean =>
  sameWork(a, b) ||
  (!!a.title &&
    !!b.title &&
    sameTitle(a.title, b.title) &&
    !differ(a.authors[0] ?? '', b.authors[0] ?? ''));

/** Each parsed file's works, in the order of its entries. */
const known = new WeakMap<ParsedBib, Work[]>();
function worksIn(parsed: ParsedBib): Work[] {
  let works = known.get(parsed);
  if (!works) known.set(parsed, (works = parsed.entries.map(workOf)));
  return works;
}

/** The library's entry for this work, looking in `first` before the rest. */
export function findWork(
  sources: Record<string, string>,
  entry: Pick<BibEntry, 'type' | 'fields'>,
  first = ''
): { file: string; key: string } | null {
  const wanted = workOf(entry);
  const files = Object.keys(sources).sort(
    (a, b) => Number(b === first) - Number(a === first)
  );
  for (const file of files) {
    const parsed = parseBibCached(sources[file]);
    const at = worksIn(parsed).findIndex((w) => sameWork(w, wanted));
    if (at >= 0) return { file, key: parsed.entries[at].key };
  }
  return null;
}

/** The library's entry for the work that `text`, a .bib entry, describes. */
export function entryWork(
  sources: Record<string, string>,
  text: string,
  first = ''
): { file: string; key: string } | null {
  const [entry] = parseBib(text).entries;
  return entry ? findWork(sources, entry, first) : null;
}

/** The library's entry for what was typed into Add reference. */
export function findInput(
  sources: Record<string, string>,
  input: string,
  first = ''
): { file: string; key: string } | null {
  const read = parseReferenceInput(input);
  if (read.kind === 'invalid') return null;
  const fields = new Map([
    read.kind === 'doi' ? ['doi', read.doi] : ['url', read.url],
  ] as [string, string][]);
  return findWork(sources, { type: 'misc', fields }, first);
}
