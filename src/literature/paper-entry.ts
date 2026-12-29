import type { BibEntry } from '../latex/bibtex/bib-parser.ts';
import { splitNames } from '../latex/bibtex/names.ts';
import { plain } from '../references/cite-index.ts';
import { webUrl } from './paper.ts';
import type { Paper } from './paper.ts';

function wholeName(name: string) {
  const words = name.split(/\s+/);
  const family = words.pop();
  return words.length ? { family, given: words.join(' ') } : { literal: name };
}

/**
 * An index's record as CSL-JSON, for a paper with no DOI to look up. The
 * indexes give names whole, so the last word is taken for the family name.
 */
export function paperToCsl(p: Paper): Record<string, unknown> {
  const url = webUrl(p.url);
  return {
    type: p.venue ? 'article-journal' : 'document',
    title: p.title,
    author: p.authors.map((a) => wholeName(a.name)),
    ...(p.venue ? { 'container-title': p.venue } : {}),
    ...(p.year ? { issued: { 'date-parts': [[Number(p.year)]] } } : {}),
    ...(p.doi ? { DOI: p.doi } : {}),
    ...(url ? { URL: url } : {}),
  };
}

/** A .bib entry's type and what holds it, in CSL's words. */
const TYPES: Record<string, string> = {
  article: 'article-journal',
  book: 'book',
  incollection: 'chapter',
  inproceedings: 'paper-conference',
  phdthesis: 'thesis',
  techreport: 'report',
};

/** "Lee, Ann", "Ann Lee" or "{UNESCO}". */
function bibName(name: string) {
  const comma = name.replace(/\{[^{}]*\}/g, (s) => 'x'.repeat(s.length));
  const at = comma.indexOf(',');
  if (at >= 0)
    return {
      family: plain(name.slice(0, at)),
      given: plain(name.slice(at + 1)),
    };
  return /^\{.*\}$/.test(name)
    ? { literal: plain(name) }
    : wholeName(plain(name));
}

/**
 * The paper as CSL-JSON for Zotero. Its library entry, usually doi.org's
 * record, says more than the index did: name parts, volume, pages.
 */
export function zoteroRecord(
  p: Paper,
  entry?: BibEntry
): Record<string, unknown> {
  const field = (...names: string[]) =>
    names.map((n) => plain(entry?.fields.get(n) ?? '')).find(Boolean);
  const authors = entry?.fields.get('author');
  const more = {
    type: TYPES[entry?.type ?? ''],
    author: authors && splitNames(authors).map(bibName),
    'container-title': field('journal', 'booktitle'),
    volume: field('volume'),
    issue: field('number'),
    page: field('pages')?.replace(/\s*[-–]+\s*/g, '-'),
    publisher: field('publisher', 'school', 'institution'),
    abstract: p.abstract,
  };
  return {
    ...paperToCsl(p),
    ...Object.fromEntries(Object.entries(more).filter(([, value]) => value)),
  };
}
