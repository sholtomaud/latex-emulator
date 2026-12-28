/**
 * The open scholarly indexes (ADR 0057): what to ask each, and how to read
 * its answer. A request carries the search words and nothing else about
 * the user. Every answer is untrusted and read field by field. Pure.
 *
 * arXiv's own API is not here: it sends no CORS headers, on purpose
 * (groups.google.com/a/arxiv.org/g/api/c/lEfDj-CT3oY), so a web page can't
 * read it. OpenAlex and Semantic Scholar both index arXiv.
 */
import { parseReferenceInput } from '../references/input.ts';
import { plainText, webUrl } from './paper.ts';
import type { Paper, PaperAuthor } from './paper.ts';

export interface IndexKeys {
  /** Optional: OpenAlex answers without one, for a smaller daily budget. */
  openAlexKey?: string;
}

export interface PaperIndex {
  name: string;
  /** Takes several searches at once; the others get only the first. */
  many: boolean;
  request(query: string, keys: IndexKeys): { url: string };
  /** The papers in an answer; none when it has another shape. */
  parse(answer: unknown): Paper[];
}

/** Results asked of each index for one search. */
const LIMIT = 25;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const count = (v: unknown) => (typeof v === 'number' ? v : null);
const year = (v: unknown) => /\d{4}/.exec(String(v ?? ''))?.[0] ?? '';
const orcidOf = (v: unknown) =>
  /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/.exec(String(v ?? ''))?.[0];
const doiOf = (v: unknown) => {
  const r = parseReferenceInput(typeof v === 'string' ? v : '');
  return r.kind === 'doi' ? r.doi : '';
};
const author = (
  name: string,
  orcid?: string,
  institution?: string
): PaperAuthor => ({
  name,
  ...(orcid ? { orcid } : {}),
  ...(institution ? { institution } : {}),
});

/** No abstract is longer; a wrong position must not make a huge array. */
const MAX_WORDS = 5000;

/** OpenAlex gives abstracts as word → positions. */
function fromInvertedIndex(index: unknown): string {
  const words: string[] = [];
  for (const [word, at] of Object.entries(obj(index)))
    for (const i of Array.isArray(at) ? at : [])
      if (Number.isInteger(i) && i >= 0)
        words[i < MAX_WORDS ? i : words.length] = word;
  return plainText(words.filter(Boolean).join(' '));
}

const withTitle = (papers: Paper[]) => papers.filter((p) => p.title);

/** Types worth telling apart from an article. */
const KINDS = new Set(['preprint', 'dataset', 'review', 'dissertation']);

/** developers.openalex.org: /works?search=, at most 100 per page. */
export const openAlex: PaperIndex = {
  name: 'OpenAlex',
  many: true,
  request: (query, { openAlexKey }) => ({
    url: `https://api.openalex.org/works?${new URLSearchParams({
      search: query,
      per_page: String(LIMIT),
      select:
        'id,doi,display_name,type,publication_year,cited_by_count,is_retracted,authorships,primary_location,open_access,abstract_inverted_index',
      ...(openAlexKey ? { api_key: openAlexKey } : {}),
    })}`,
  }),
  parse: (answer) =>
    withTitle(
      list(obj(answer).results).map((w) => {
        const location = obj(w.primary_location);
        const kind = String(w.type);
        return {
          ...(KINDS.has(kind) ? { kind } : {}),
          title: plainText(w.display_name ?? w.title),
          authors: list(w.authorships)
            .map((a) =>
              author(
                plainText(obj(a.author).display_name),
                orcidOf(obj(a.author).orcid),
                plainText(list(a.institutions)[0]?.display_name)
              )
            )
            .filter((a) => a.name),
          year: year(w.publication_year),
          venue: plainText(obj(location.source).display_name),
          doi: doiOf(w.doi),
          url: webUrl(location.landing_page_url) || webUrl(w.id),
          openAccess: webUrl(obj(w.open_access).oa_url),
          abstract: fromInvertedIndex(w.abstract_inverted_index),
          citations: count(w.cited_by_count),
          retracted: w.is_retracted === true,
          sources: ['OpenAlex'],
        };
      })
    ),
};

/** The works with these DOIs, at most 100 (developers.openalex.org: OR filters). */
export const openAlexByDoi = (dois: string[], { openAlexKey }: IndexKeys) => ({
  url: `https://api.openalex.org/works?${new URLSearchParams({
    filter: `doi:${dois.join('|')}`,
    per_page: String(dois.length),
    select: 'id,doi,display_name,publication_year,abstract_inverted_index',
    ...(openAlexKey ? { api_key: openAlexKey } : {}),
  })}`,
  parse: openAlex.parse,
});

/** Its public pool allows one request at a time, one a second. */
export const crossref: PaperIndex = {
  name: 'Crossref',
  many: false,
  request: (query) => ({
    url: `https://api.crossref.org/v1/works?${new URLSearchParams({
      'query.bibliographic': query,
      rows: String(LIMIT),
      select:
        'DOI,title,author,issued,container-title,abstract,is-referenced-by-count,URL',
    })}`,
  }),
  parse: (answer) =>
    withTitle(
      list(obj(obj(answer).message).items).map((w) => {
        const first = (v: unknown) => plainText(Array.isArray(v) ? v[0] : v);
        const issued = obj(w.issued)['date-parts'];
        return {
          title: first(w.title),
          authors: list(w.author)
            .map((a) =>
              author(
                plainText(a.name) ||
                  [plainText(a.given), plainText(a.family)]
                    .filter(Boolean)
                    .join(' '),
                orcidOf(a.ORCID),
                plainText(list(a.affiliation)[0]?.name)
              )
            )
            .filter((a) => a.name),
          year: year(Array.isArray(issued) ? issued[0] : ''),
          venue: first(w['container-title']),
          doi: doiOf(w.DOI),
          url: webUrl(w.URL),
          openAccess: '',
          abstract: plainText(w.abstract),
          citations: count(w['is-referenced-by-count']),
          retracted: false,
          sources: ['Crossref'],
        };
      })
    ),
};

/** api.semanticscholar.org/api-docs/graph: paper relevance search. */
export const semanticScholar: PaperIndex = {
  name: 'Semantic Scholar',
  many: false,
  request: (query) => ({
    url: `https://api.semanticscholar.org/graph/v1/paper/search?${new URLSearchParams(
      {
        // "Hyphenated query terms yield no matches (replace it with space)".
        query: query.replace(/-/g, ' '),
        limit: String(LIMIT),
        fields:
          'title,abstract,authors,year,venue,externalIds,citationCount,url,openAccessPdf',
      }
    )}`,
  }),
  parse: (answer) =>
    withTitle(
      list(obj(answer).data).map((w) => {
        const ids = obj(w.externalIds);
        return {
          title: plainText(w.title),
          authors: list(w.authors)
            .map((a) => author(plainText(a.name)))
            .filter((a) => a.name),
          year: year(w.year),
          venue: plainText(w.venue),
          doi: doiOf(ids.DOI) || (ids.ArXiv ? doiOf(`arXiv:${ids.ArXiv}`) : ''),
          url: webUrl(w.url),
          openAccess: webUrl(obj(w.openAccessPdf).url),
          abstract: plainText(w.abstract),
          citations: count(w.citationCount),
          retracted: false,
          sources: ['Semantic Scholar'],
        };
      })
    ),
};

/** OpenAlex again, for works published after a year (developers.openalex.org). */
export const openAlexAfter = (after: number): PaperIndex => ({
  ...openAlex,
  many: false,
  request: (query, keys) => ({
    url: `${openAlex.request(query, keys).url}&${new URLSearchParams({ filter: `publication_year:>${after}` })}`,
  }),
});

export const INDEXES: PaperIndex[] = [openAlex, crossref, semanticScholar];
