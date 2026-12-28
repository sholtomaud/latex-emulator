/**
 * Ways to a work's full text (ADR 0059): the user's library, by OpenURL
 * and by its proxy, and Google Scholar. Links only: nothing is sent until
 * the user follows one. Pure.
 */
import { parseBibCached } from '../../latex/bibtex/bib-cache.ts';
import { formatName } from '../../latex/bibtex/names.ts';
import { indexLibrary, plain } from '../../references/cite-index.ts';
import { parseReferenceInput } from '../../references/input.ts';
import { webUrl } from '../paper.ts';
import type { Paper } from '../paper.ts';

/** What finds a work; '' where unknown. */
export interface Work {
  title: string;
  /** The first author's last name. */
  author: string;
  year: string;
  doi: string;
  isbn: string;
  journal: string;
  volume: string;
  issue: string;
  /** Its first page. */
  page: string;
}

/** A work of the references library. */
export interface LibraryWork extends Work {
  key: string;
  /** "Lee and Kim" */
  authors: string;
}

/** What the user's library gave them. */
export interface Access {
  /** The link resolver's base address (OpenURL). */
  resolver: string;
  /** EZproxy's address, with or without its /login?url=. */
  proxy: string;
  /** Their email address, which Unpaywall asks for. */
  email: string;
}

export const NO_ACCESS: Access = { resolver: '', proxy: '', email: '' };

/** Checked and tidied, or the first field that is wrong. */
export function parseAccess(
  given: Access
): { ok: true; access: Access } | { ok: false; field: keyof Access } {
  const access = {
    resolver: given.resolver.trim(),
    proxy: given.proxy.trim(),
    email: given.email.trim(),
  };
  if (access.resolver && !webUrl(access.resolver))
    return { ok: false, field: 'resolver' };
  if (access.proxy && !webUrl(access.proxy))
    return { ok: false, field: 'proxy' };
  if (access.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(access.email))
    return { ok: false, field: 'email' };
  return { ok: true, access };
}

/**
 * The library's link resolver, asked for a work: OpenURL 1.0
 * (ANSI/NISO Z39.88-2004), key/encoded-value format, by-value metadata.
 */
export function openUrl(resolver: string, w: Work): string {
  const url = new URL(resolver);
  const book = !w.journal && !!w.isbn;
  const values: Record<string, string> = {
    url_ver: 'Z39.88-2004',
    ctx_ver: 'Z39.88-2004',
    rfr_id: 'info:sid/latex-emulator',
    rft_val_fmt: `info:ofi/fmt:kev:mtx:${book ? 'book' : 'journal'}`,
    'rft.genre': book ? 'book' : 'article',
    [book ? 'rft.btitle' : 'rft.atitle']: w.title,
    'rft.jtitle': w.journal,
    'rft.volume': w.volume,
    'rft.issue': w.issue,
    'rft.spage': w.page,
    'rft.isbn': w.isbn.replace(/[^\dX]/gi, ''),
    'rft.aulast': w.author,
    'rft.date': w.year,
    rft_id: w.doi && `info:doi/${w.doi}`,
  };
  for (const [name, value] of Object.entries(values))
    if (value) url.searchParams.set(name, value);
  return url.href;
}

/**
 * A page through EZproxy's starting point URL: `…/login?url=` takes the
 * rest of the address as it is, `…/login?qurl=` takes it encoded
 * (help.oclc.org, EZproxy "Starting point URLs").
 */
export function proxied(proxy: string, target: string): string {
  if (/[?&]qurl=$/.test(proxy)) return proxy + encodeURIComponent(target);
  if (/[?&]url=$/.test(proxy)) return proxy + target;
  const base = proxy.replace(/\/+$/, '').replace(/\/login$/, '');
  return `${base}/login?url=${target}`;
}

/** Google Scholar has no API: a search the user opens. */
export function scholarLink(w: Work): string {
  const q = w.doi || `"${w.title.replace(/"/g, '')}"`;
  return `https://scholar.google.com/scholar?${new URLSearchParams({ q })}`;
}

/** Every work of the library, by title. */
export function libraryWorks(sources: Record<string, string>): LibraryWork[] {
  return indexLibrary(sources).map(({ key, file, authors, year, title }) => {
    const { fields } = parseBibCached(sources[file]).entries.find(
      (e) => e.key === key
    )!;
    const field = (name: string) => plain(fields.get(name) ?? '');
    const names = fields.get('author') || fields.get('editor') || '';
    const doi = parseReferenceInput(field('doi') || field('url'));
    return {
      key,
      authors,
      title,
      author: names ? plain(formatName(names, 1, '{vv~}{ll}')) : '',
      year,
      doi: doi.kind === 'doi' ? doi.doi : '',
      isbn: field('isbn'),
      journal: field('journal'),
      volume: field('volume'),
      issue: field('number'),
      page: /^[^\s,–-]+/.exec(field('pages'))?.[0] ?? '',
    };
  });
}

/** A paper from the open indexes. */
export const workOf = (p: Paper): Work => ({
  title: p.title,
  author: p.authors[0]?.name.split(/\s+/).at(-1) ?? '',
  year: p.year,
  doi: p.doi,
  isbn: '',
  journal: p.venue,
  volume: '',
  issue: '',
  page: '',
});
