/**
 * What a cited work says, to check a claim against (ADR 0039): the
 * reader's annotations and the passages on the claim from Zotero, through
 * our plugin, and the abstract from Zotero or the .bib entry. Zotero is
 * sent the work's title (or author and year) and the claim's words, on
 * this computer only. Pure: the plugin call is passed in.
 */
import type {
  FullTextResult,
  ItemAnnotations,
  ItemSummary,
} from '../../zotero-plugin/src/protocol.ts';
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { indexLibrary } from './cite-index.ts';
import { parseReferenceInput } from './input.ts';
import { asciiFold } from './keys.ts';

export type PluginCall = (
  name: string,
  args: Record<string, unknown>
) => Promise<{ ok: true; result: unknown } | { ok: false; message: string }>;

export interface Work {
  /** Its key as written in the library. */
  key: string;
  authors: string;
  year: string;
  title: string;
  /** '' when the entry has none. */
  doi: string;
  abstract: string;
}

export interface Evidence {
  /** The best there is: its text, the reader's marks, its abstract, nothing. */
  basis: 'text' | 'annotations' | 'abstract' | 'none';
  abstract: string;
  annotations: { text: string; comment: string; page: string }[];
  passages: { text: string; page: number | null }[];
}

/** Characters of the source's text to read for one claim. */
const PASSAGE_CHARS = 8000;
const ANNOTATION_CHARS = 4000;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The library's entry for a key; null when it has none. */
export function workFor(
  sources: Record<string, string>,
  key: string
): Work | null {
  const lower = key.toLowerCase();
  const about = indexLibrary(sources).find(
    (e) => e.key.toLowerCase() === lower
  );
  if (!about) return null;
  const { fields } = parseBibCached(sources[about.file]).entries.find(
    (e) => e.key === about.key
  )!;
  const doi = parseReferenceInput(fields.get('doi') || fields.get('url') || '');
  return {
    key: about.key,
    authors: about.authors,
    year: about.year,
    title: about.title,
    doi: doi.kind === 'doi' ? doi.doi : '',
    abstract: oneLine(fields.get('abstract') ?? ''),
  };
}

/** A title to compare: letters and digits only. */
const bare = (s: string) =>
  asciiFold(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

type Known = Pick<Evidence, 'abstract' | 'annotations'> & { item: string };

/** Reads sources for one run, looking each work up once. */
export class SourceReader {
  /** Why Zotero couldn't be used, or not fully ('' when it could). */
  problem = '';
  private call: PluginCall;
  private off = false;
  private known = new Map<string, Promise<Known | null>>();

  constructor(call: PluginCall) {
    this.call = call;
  }

  async read(work: Work, claim: string): Promise<Evidence> {
    let known = this.known.get(work.key);
    if (!known) {
      known = this.lookUp(work);
      this.known.set(work.key, known);
    }
    const source = await known;
    const abstract = source?.abstract || work.abstract;
    const annotations = source?.annotations ?? [];
    const passages = source ? await this.passages(source.item, claim) : [];
    return {
      basis: passages.length
        ? 'text'
        : annotations.length
          ? 'annotations'
          : abstract
            ? 'abstract'
            : 'none',
      abstract,
      annotations,
      passages,
    };
  }

  private async lookUp(work: Work): Promise<Known | null> {
    const item = await this.find(work);
    if (!item) return null;
    const got = await this.call('get_item', { key: item });
    const fields = got.ok
      ? (got.result as { item?: { fields?: Record<string, string> } }).item
          ?.fields
      : undefined;
    const marks = await this.call('get_annotations', { key: item });
    // Reading marks fails only when the plugin can't do it at all.
    if (!marks.ok) this.problem = marks.message;
    let left = ANNOTATION_CHARS;
    const annotations = marks.ok
      ? ((marks.result as Partial<ItemAnnotations>).annotations ?? [])
          .map((a) => ({
            text: oneLine(a.text),
            comment: oneLine(a.comment),
            page: a.pageLabel,
          }))
          .filter((a) => (left -= a.text.length + a.comment.length) >= 0)
      : [];
    return { item, abstract: oneLine(fields?.abstractNote ?? ''), annotations };
  }

  /** The work's Zotero item: the same key or the same title, nothing looser. */
  private async find(work: Work): Promise<string | null> {
    const queries = [work.title, `${work.authors.split(' ')[0]} ${work.year}`]
      .map((q) => q.trim().slice(0, 200))
      .filter(Boolean);
    for (const query of queries) {
      if (this.off) return null;
      const r = await this.call('search_items', { query, limit: 25 });
      if (!r.ok) {
        this.off = true;
        this.problem = r.message;
        return null;
      }
      const items = (r.result as { items?: ItemSummary[] }).items ?? [];
      const hit =
        items.find(
          (i) => i.citationKey?.toLowerCase() === work.key.toLowerCase()
        ) ?? items.find((i) => bare(i.title) === bare(work.title));
      if (hit) return hit.key;
    }
    return null;
  }

  private async passages(
    key: string,
    claim: string
  ): Promise<Evidence['passages']> {
    const r = await this.call('get_fulltext', {
      key,
      query: claim.slice(0, 500),
      max_chars: PASSAGE_CHARS,
    });
    // No text to read (a scan, no attachment) is not a problem to report.
    return r.ok
      ? ((r.result as Partial<FullTextResult>).parts ?? []).map((p) => ({
          text: oneLine(p.text),
          page: p.page,
        }))
      : [];
  }
}
