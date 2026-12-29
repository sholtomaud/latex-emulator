/**
 * The author's own publications in the references library (ADR 0062), and
 * each as a line of a CV. Pure.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import type { BibEntry } from '../latex/bibtex/bib-parser.ts';
import { formatName, numNames } from '../latex/bibtex/names.ts';
import { escapeUrl } from '../convert/escape.ts';
import { webUrl } from '../literature/paper.ts';
import { plain } from '../references/cite-index.ts';
import { parseReferenceInput } from '../references/input.ts';
import { asciiFold } from '../references/keys.ts';
import type { Profile } from './profile.ts';

export const KINDS = [
  'Journal articles',
  'Books',
  'Book chapters',
  'Conference papers',
  'Preprints',
  'Theses',
  'Other work',
] as const;
export type Kind = (typeof KINDS)[number];

export interface Work {
  key: string;
  kind: Kind;
  /** "2026", or '' when the entry has none. */
  year: string;
  title: string;
  /** Where it appeared, as plain text. */
  venue: string;
  /** "https://doi.org/…", or its page, or ''. */
  link: string;
  /** The whole reference, with the author's name in bold. */
  latex: string;
}

const letters = (s: string) =>
  asciiFold(s)
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** A last name, and the first letter of the first name ('' if unknown). */
function nameKey(names: string, i: number): { last: string; initial: string } {
  return {
    last: letters(formatName(names, i, '{vv}{ll}')),
    initial: letters(formatName(names, i, '{ff}')).slice(0, 1),
  };
}

/** Is the i-th of these names the author, by last name and first initial? */
function isMe(me: ReturnType<typeof nameKey>[], names: string, i: number) {
  const n = nameKey(names, i);
  return me.some(
    (m) =>
      m.last === n.last && (!m.initial || !n.initial || m.initial === n.initial)
  );
}

function kindOf(e: BibEntry): Kind {
  const field = (name: string) => plain(e.fields.get(name) ?? '');
  const where = `${field('journal')} ${field('howpublished')} ${field('publisher')} ${field('note')} ${field('archiveprefix')} ${field('url')}`;
  const preprint = /arxiv|biorxiv|medrxiv|preprint|zenodo|osf\.io|ssrn/i.test(
    where
  );
  switch (e.type) {
    case 'article':
      return preprint ? 'Preprints' : 'Journal articles';
    case 'book':
      return 'Books';
    case 'inbook':
    case 'incollection':
      return 'Book chapters';
    case 'inproceedings':
    case 'conference':
      return 'Conference papers';
    case 'phdthesis':
    case 'mastersthesis':
      return 'Theses';
    default:
      return preprint || field('eprint') ? 'Preprints' : 'Other work';
  }
}

function linkOf(e: BibEntry): string {
  const field = (name: string) => plain(e.fields.get(name) ?? '');
  const id = parseReferenceInput(field('doi') || field('url'));
  if (id.kind === 'doi') return `https://doi.org/${id.doi}`;
  return webUrl(field('url'));
}

/** Its text ends a sentence, whatever it ended with. */
const sentence = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);

/** The fields are LaTeX already: a .bib file holds nothing else. */
function reference(e: BibEntry, me: ReturnType<typeof nameKey>[]): string {
  const field = (name: string) =>
    (e.fields.get(name) ?? '')
      // The one slip that would stop pdflatex, and common in exports.
      .replace(/(?<!\\)&/g, '\\&')
      .replace(/\s+/g, ' ')
      .trim();
  const names = field('author') || field('editor');
  const count = names ? numNames(names) : 0;
  const people = Array.from({ length: count }, (_, i) => {
    if (/^others$/i.test(formatName(names, i + 1, '{ll}'))) return 'et al.';
    const name = formatName(names, i + 1, '{f.~}{vv~}{ll}{, jj}');
    return isMe(me, names, i + 1) ? `\\textbf{${name}}` : name;
  });
  const last = people.at(-1) ?? '';
  const authors =
    count < 2 || last === 'et al.'
      ? people.join(', ')
      : `${people.slice(0, -1).join(', ')} and ${last}`;
  const within = field('journal') || field('booktitle');
  const from = field('school') || field('howpublished') || field('publisher');
  const title = field('title');
  const issue = field('number') && `(${field('number')})`;
  const pages = field('pages').replace(/\s*[-–]+\s*/, '--');
  const where = [
    within ? `\\emph{${within}}` : from,
    field('volume') && `${field('volume')}${issue}`,
    pages,
  ].filter(Boolean);
  const link = linkOf(e);
  return [
    authors && `${authors}${field('year') ? ` (${field('year')})` : ''}.`,
    // What stands alone is in italics: the book, not its publisher.
    title && sentence(e.type === 'book' ? `\\emph{${title}}` : title),
    where.length && sentence(where.join(', ')),
    link && `\\url{${escapeUrl(link)}}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The author's works in the library, newest first. */
export function myWorks(
  sources: Record<string, string>,
  profile: Profile
): Work[] {
  const me = [profile.name, ...profile.otherNames.split('\n')]
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => nameKey(n, 1));
  if (!me.length) return [];
  const seen = new Set<string>();
  const works: Work[] = [];
  for (const source of Object.values(sources))
    for (const e of parseBibCached(source).entries) {
      const names = e.fields.get('author') || e.fields.get('editor') || '';
      if (!names || seen.has(e.key.toLowerCase())) continue;
      const all = Array.from({ length: numNames(names) }, (_, i) => i + 1);
      if (!all.some((i) => isMe(me, names, i))) continue;
      seen.add(e.key.toLowerCase());
      works.push({
        key: e.key,
        kind: kindOf(e),
        year: /\d{4}/.exec(e.fields.get('year') ?? '')?.[0] ?? '',
        title: plain(e.fields.get('title') ?? ''),
        venue: plain(
          e.fields.get('journal') ||
            e.fields.get('booktitle') ||
            e.fields.get('publisher') ||
            ''
        ),
        link: linkOf(e),
        latex: reference(e, me),
      });
    }
  return works.sort(
    (a, b) => b.year.localeCompare(a.year) || a.title.localeCompare(b.title)
  );
}
