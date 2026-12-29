/**
 * The index of the author's own papers, on this device (ADR 0057): each
 * library entry's full text where Zotero has it, else its abstract, cut
 * into passages. Everything it touches is passed in, so this is tested in
 * Node.
 */
import { Store } from '../../core/store.ts';
import type {
  FullTextResult,
  ItemDetail,
} from '../../../zotero-plugin/src/protocol.ts';
import { indexLibrary } from '../../references/cite-index.ts';
import { SourceReader, workFor } from '../../references/source-evidence.ts';
import type { PluginCall, Work } from '../../references/source-evidence.ts';
import { embed } from './embeddings.ts';
import { splitPages, splitPassages } from './passages.ts';
import type { Passage } from './passages.ts';
import { recall } from './recall.ts';
import type { IndexedPaper, Recalled } from './recall.ts';

export interface IndexStore {
  all(): Promise<IndexedPaper[]>;
  put(paper: IndexedPaper): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Without IndexedDB: for this session. */
export class MemoryIndex implements IndexStore {
  private papers = new Map<string, IndexedPaper>();
  all() {
    return Promise.resolve([...this.papers.values()]);
  }
  put(paper: IndexedPaper) {
    this.papers.set(paper.key, paper);
    return Promise.resolve();
  }
  delete(key: string) {
    this.papers.delete(key);
    return Promise.resolve();
  }
}

export interface IndexerDeps {
  store(): Promise<IndexStore>;
  /** The references library: .bib sources by file name. */
  sources(): Record<string, string>;
  zotero: PluginCall;
  /** The local embedding server's address; '' to go by words alone. */
  server(): string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export interface IndexState {
  running: boolean;
  status: string;
}

/** get_fulltext gives at most this many characters at once. */
const PART = 50_000;
/** Of one paper; a thesis has about this much. */
const MAX_TEXT = 600_000;

const count = (n: number) => `${n} paper${n === 1 ? '' : 's'}`;
/** The entry a record was made from: another work under its key differs. */
const sourceOf = (w: Work) =>
  JSON.stringify([w.title, w.year, w.doi.toLowerCase()]);
const message = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');

export class PaperIndexer {
  readonly store = new Store<IndexState>({ running: false, status: '' });
  private deps: IndexerDeps;
  private abort: AbortController | null = null;

  constructor(deps: IndexerDeps) {
    this.deps = deps;
  }

  stop() {
    this.abort?.abort();
  }

  private works(): Map<string, Work> {
    const sources = this.deps.sources();
    return new Map(
      indexLibrary(sources).map(({ key }) => [key, workFor(sources, key)!])
    );
  }

  /** The records whose entries are still in the library, as they were. */
  papers(): Promise<IndexedPaper[]> {
    return this.current();
  }

  private async current(): Promise<IndexedPaper[]> {
    const works = this.works();
    return (await (await this.deps.store()).all()).filter((p) => {
      const work = works.get(p.key);
      return !!work && sourceOf(work) === p.source;
    });
  }

  /** The passages closest to a question, best first. */
  async recall(query: string, limit?: number): Promise<Recalled[]> {
    const papers = await this.current();
    const server = this.deps.server();
    if (!server || !papers.some((p) => p.vectors))
      return recall(papers, query, { limit });
    const asked = await embed(server, [query], {
      fetch: this.deps.fetch,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null); // The words still work.
    return recall(papers, query, {
      limit,
      vector: asked?.vectors[0],
      model: asked?.model,
    });
  }

  /** Keep an abstract the search already had. Sends nothing. */
  async remember(key: string, abstract: string): Promise<void> {
    const work = this.works().get(key);
    if (!work || !abstract) return;
    if ((await this.current()).some((p) => p.key === key)) return;
    await (
      await this.deps.store()
    ).put(record(work, 'abstract', splitPassages(abstract, null)));
  }

  /** Read what the index lacks, and forget what left the library. */
  async build(): Promise<void> {
    if (this.abort) return;
    const abort = new AbortController();
    this.abort = abort;
    this.store.setState({ running: true, status: 'Reading your library…' });
    let status: string;
    try {
      status = await this.read(abort.signal);
    } catch (e) {
      status = `Stopped: ${message(e)}.`;
    }
    this.abort = null;
    this.store.setState({ running: false, status });
  }

  private async read(signal: AbortSignal): Promise<string> {
    const store = await this.deps.store();
    const works = this.works();
    const have = new Map((await this.current()).map((p) => [p.key, p]));
    for (const { key } of await store.all())
      if (!have.has(key)) await store.delete(key);
    if (!works.size) return 'Your library has no papers yet.';

    // One try, to learn whether it answers and with which model.
    const server = this.deps.server();
    let problem = '';
    const vectorsOf = (texts: string[]) =>
      embed(server, texts, { fetch: this.deps.fetch, signal });
    let model = '';
    if (server)
      try {
        model = (await vectorsOf(['ready'])).model;
      } catch (e) {
        problem = `${message(e)}.`;
      }

    const reader = new SourceReader(this.deps.zotero);
    let done = 0;
    for (const work of works.values()) {
      if (signal.aborted) break;
      this.store.setState({
        status: `Reading paper ${++done} of ${works.size}…`,
      });
      const old = have.get(work.key);
      let paper: IndexedPaper | null = old ?? null;
      if (old?.basis !== 'text')
        paper = (await this.contents(work, reader, signal)) ?? paper;
      if (signal.aborted) break;
      if (!paper) continue;
      if (model && paper.model !== model)
        try {
          paper = {
            ...paper,
            ...(await vectorsOf(paper.passages.map((p) => p.text))),
          };
        } catch (e) {
          model = '';
          if (!signal.aborted) problem = `${message(e)}.`;
        }
      if (paper !== old) await store.put(paper);
      have.set(work.key, paper);
    }
    return [
      signal.aborted ? 'Stopped.' : '',
      this.tally([...have.values()], signal.aborted ? 0 : works.size),
      reader.problem,
      problem,
    ]
      .filter(Boolean)
      .join(' ');
  }

  private tally(papers: IndexedPaper[], total: number): string {
    const texts = papers.filter((p) => p.basis === 'text').length;
    const rest = papers.length - texts;
    const with_ = (n: number, what: string) =>
      n ? [`${n} with ${n === 1 ? 'its' : 'their'} ${what}`] : [];
    const parts = [
      ...with_(texts, 'full text'),
      ...with_(rest, 'abstract only'),
    ].join(', ');
    const none = total - papers.length;
    return `${count(papers.length)} indexed${parts ? `: ${parts}` : ''}.${none > 0 ? ` ${none} ${none === 1 ? 'has' : 'have'} neither.` : ''}`;
  }

  /** What the index holds, without reading anything new. */
  async describe(): Promise<void> {
    const papers = await this.current().catch(() => []);
    if (this.abort || this.store.getState().status || !papers.length) return;
    this.store.setState({ status: this.tally(papers, 0) });
  }

  /** A paper's text from Zotero, else its abstract; null without either. */
  private async contents(
    work: Work,
    reader: SourceReader,
    signal: AbortSignal
  ): Promise<IndexedPaper | null> {
    const item = await reader.itemOf(work);
    if (item) {
      const passages: Passage[] = [];
      let offset: number | null = 0;
      while (offset !== null && offset < MAX_TEXT && !signal.aborted) {
        const r = await this.deps.zotero('get_fulltext', {
          key: item,
          max_chars: PART,
          ...(offset ? { offset } : {}),
        });
        // No text to read (a scan, no attachment) is not a problem.
        if (!r.ok) break;
        const { parts = [], nextOffset = null } =
          r.result as Partial<FullTextResult>;
        for (const p of parts) passages.push(...splitPages(p.text, p.page));
        offset = nextOffset !== null && nextOffset > offset ? nextOffset : null;
      }
      if (passages.length) return record(work, 'text', passages);
    }
    let { abstract } = work;
    if (!abstract && item) {
      const r = await this.deps.zotero('get_item', { key: item });
      const got = r.ok ? (r.result as { item?: Partial<ItemDetail> }) : {};
      abstract = got.item?.fields?.abstractNote ?? '';
    }
    const passages = splitPassages(abstract, null);
    return passages.length ? record(work, 'abstract', passages) : null;
  }
}

const record = (
  work: Work,
  basis: IndexedPaper['basis'],
  passages: Passage[]
): IndexedPaper => ({
  key: work.key,
  title: work.title,
  authors: work.authors,
  year: work.year,
  basis,
  source: sourceOf(work),
  passages,
});
