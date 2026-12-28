/**
 * What a repository wants to know about a paper (ADR 0060): filled in from
 * the document, edited by the author, and written as Zenodo's metadata.
 * Pure.
 */
import { formatName } from '../latex/bibtex/names.ts';
import { parseReferenceInput } from '../references/input.ts';
import { frontMatter } from '../submission/outline.ts';
import { ARTICLE } from './zenodo.ts';

export interface Creator {
  /** As it is indexed: "Odum, Howard T." */
  name: string;
  orcid: string;
  affiliation: string;
}

export interface Details {
  title: string;
  creators: Creator[];
  abstract: string;
  keywords: string[];
  licence: string;
  /** Zenodo's publication_type. */
  kind: string;
  /** Zenodo communities, by the name in their address. */
  communities: string[];
  /** The published article, once there is one. */
  articleDoi: string;
}

export const LICENCES: [string, string][] = [
  ['cc-by-4.0', 'CC BY 4.0: reuse with credit'],
  ['cc-by-sa-4.0', 'CC BY-SA 4.0: the same, shared alike'],
  ['cc-by-nc-4.0', 'CC BY-NC 4.0: not commercially'],
  ['cc-by-nc-nd-4.0', 'CC BY-NC-ND 4.0: nor changed'],
  ['cc0-1.0', 'CC0 1.0: no conditions'],
];

/** From https://developers.zenodo.org/ (read December 2026). */
export const KINDS: [string, string][] = [
  ['preprint', 'Preprint'],
  ['article', 'Journal article'],
  ['conferencepaper', 'Conference paper'],
  ['workingpaper', 'Working paper'],
  ['report', 'Report'],
  ['thesis', 'Thesis'],
];

const ORCID = /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/i;

/** An ORCID iD with a good check digit (ISO 7064 mod 11-2), or ''. */
export function orcidOf(text: string): string {
  const id = ORCID.exec(text)?.[0].toUpperCase();
  if (!id) return '';
  const digits = id.replace(/-/g, '');
  let total = 0;
  for (const d of digits.slice(0, 15)) total = (total + Number(d)) * 2;
  const check = (12 - (total % 11)) % 11;
  return digits[15] === (check === 10 ? 'X' : String(check)) ? id : '';
}

/** "Howard T. Odum" as "Odum, Howard T."; one already so is left alone. */
export function indexedName(name: string): string {
  const plain = name.replace(/\s+/g, ' ').trim();
  if (!plain || plain.includes(',') || !plain.includes(' ')) return plain;
  const part = (format: string) =>
    formatName(plain, 1, format).replace(/~/g, ' ').trim();
  return `${part('{vv }{ll}')}, ${part('{ff}')}`;
}

/** The authors' ORCID iDs, where the \author commands give them. */
function orcids(count: number, at: string[]): string[] {
  // article puts everyone in one \author, between \and's.
  const parts = at.length === 1 && count > 1 ? at[0].split(/\\and\b/i) : at;
  return parts.length === count
    ? parts.map(orcidOf)
    : Array.from({ length: count }, () => '');
}

export function detailsFrom(source: string, label = ''): Details {
  const front = frontMatter(source);
  const ids = orcids(
    front.authors.length,
    front.authorRanges.map((r) => source.slice(r.start, r.end))
  );
  return {
    title: front.title.replace(/\s+/g, ' ').trim(),
    creators: front.authors.map((name, i) => ({
      name: indexedName(name),
      orcid: ids[i],
      affiliation: '',
    })),
    abstract: front.abstract?.text ?? '',
    keywords: front.keywords ?? [],
    licence: 'cc-by-4.0',
    kind: /published|accepted/i.test(label) ? 'article' : 'preprint',
    communities: [],
    articleDoi: '',
  };
}

/** One author to a line: "Odum, Howard T.; 0000-0002-1825-0097; UF". */
export const creatorsText = (creators: Creator[]): string =>
  creators
    .map((c) =>
      [c.name, c.orcid, c.affiliation].join('; ').replace(/[;\s]+$/, '')
    )
    .join('\n');

/** The authors as typed, or what is wrong with a line. */
export function parseCreators(
  text: string
): { ok: true; creators: Creator[] } | { ok: false; message: string } {
  const creators: Creator[] = [];
  for (const line of text.split('\n')) {
    const [name, ...rest] = line.split(';').map((s) => s.trim());
    if (!name) continue;
    const given = rest.find((s) => ORCID.test(s)) ?? '';
    const orcid = orcidOf(given);
    if (given && !orcid)
      return {
        ok: false,
        message: `Check ${name}’s ORCID iD: ${given} has a wrong digit.`,
      };
    creators.push({
      name: indexedName(name),
      orcid,
      affiliation: rest.filter((s) => s && s !== given).join('; '),
    });
  }
  return { ok: true, creators };
}

/** A list typed with commas. */
export const parseList = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
  ),
];

/** The DOI in what was typed, '' for nothing, null when it isn't one. */
export function parseDoi(text: string): string | null {
  if (!text.trim()) return '';
  const input = parseReferenceInput(text);
  return input.kind === 'doi' ? input.doi : null;
}

/** What Zenodo won't publish without. */
export function missing(d: Details): string[] {
  return [
    ...(d.title ? [] : ['a title']),
    ...(d.creators.length ? [] : ['an author']),
    ...(d.abstract ? [] : ['an abstract']),
  ];
}

/** Text as Zenodo's description, which is HTML. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
    )
    .join('');

export interface VersionFacts {
  version: string;
  label?: string;
  createdAt: number;
  sha256: string;
}

/** Zenodo's deposit metadata: https://developers.zenodo.org/#representation */
export function zenodoMetadata(
  d: Details,
  v: VersionFacts
): Record<string, unknown> {
  return {
    upload_type: 'publication',
    publication_type: d.kind,
    publication_date: new Date(v.createdAt).toISOString().slice(0, 10),
    title: d.title,
    creators: d.creators.map((c) => ({
      name: c.name,
      ...(c.affiliation ? { affiliation: c.affiliation } : {}),
      ...(c.orcid ? { orcid: c.orcid } : {}),
    })),
    description: paragraphs(d.abstract),
    access_right: 'open',
    license: d.licence,
    prereserve_doi: true,
    version: v.label ? `${v.version} (${v.label})` : v.version,
    notes: `SHA-256 of the LaTeX source: ${v.sha256}`,
    ...(d.keywords.length ? { keywords: d.keywords } : {}),
    ...(d.communities.length
      ? { communities: d.communities.map((identifier) => ({ identifier })) }
      : {}),
    ...(d.articleDoi
      ? {
          related_identifiers: [
            { identifier: d.articleDoi, relation: ARTICLE },
          ],
        }
      : {}),
  };
}

/** The deposit as CSL-JSON, to cite it from the author's own library. */
export function depositCsl(
  d: Details,
  v: VersionFacts,
  doi: string
): Record<string, unknown> {
  const at = new Date(v.createdAt);
  return {
    type: 'document',
    title: d.title,
    author: d.creators.map(({ name }) => {
      const [family, given] = name.split(/,\s*/, 2);
      return given ? { family, given } : { literal: name };
    }),
    publisher: 'Zenodo',
    issued: { 'date-parts': [[at.getUTCFullYear(), at.getUTCMonth() + 1]] },
    DOI: doi,
  };
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter(isStr) : [];

/** Details from storage or a backup; null when they aren't. */
export function parseDetails(v: unknown): Details | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const text = (k: string) => (isStr(o[k]) ? o[k] : '');
  if (!Array.isArray(o.creators)) return null;
  return {
    title: text('title'),
    creators: o.creators.flatMap((c: unknown) => {
      const { name, orcid, affiliation } = (c ?? {}) as Partial<Creator>;
      return isStr(name)
        ? [
            {
              name,
              orcid: isStr(orcid) ? orcid : '',
              affiliation: isStr(affiliation) ? affiliation : '',
            },
          ]
        : [];
    }),
    abstract: text('abstract'),
    keywords: strings(o.keywords),
    licence: text('licence') || 'cc-by-4.0',
    kind: text('kind') || 'preprint',
    communities: strings(o.communities),
    articleDoi: text('articleDoi'),
  };
}
