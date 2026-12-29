/**
 * The originality check (#111, ADR 0064): on request, the document is
 * compared, on this device, with the papers the author already has and with
 * the open abstracts of the works it cites. Findings are comments. The only
 * thing sent is the DOIs of cited works, to get those abstracts. Everything
 * it touches is passed in, so this is tested in Node.
 */
import type { CommentsController } from '../../comments/comments-controller.ts';
import { Store } from '../../core/store.ts';
import { openAlexByDoi } from '../../literature/indexes.ts';
import type { IndexKeys } from '../../literature/indexes.ts';
import { shortNames } from '../../literature/paper.ts';
import type { Paper } from '../../literature/paper.ts';
import { splitPassages } from '../../literature/recall/passages.ts';
import type { IndexedPaper } from '../../literature/recall/recall.ts';
import { threadsIn } from '../../assistant/review/paragraphs.ts';
import { citeKeyRanges } from '../../references/cite-check.ts';
import { workFor } from '../../references/source-evidence.ts';
import type { Work } from '../../references/source-evidence.ts';
import { Manuscript, advice, withoutRepeats } from './overlap.ts';
import type { OtherText, Overlap } from './overlap.ts';

export interface OriginalityDeps {
  document(): { id: string; source: string };
  /** The references library: .bib sources by file name. */
  sources(): Record<string, string>;
  /** The index of the author's papers (ADR 0057). */
  papers(): Promise<IndexedPaper[]>;
  /** Papers the related-work radar has found, with their abstracts. */
  related(): Paper[];
  comments: CommentsController;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  keys(): IndexKeys;
  /** Let the page breathe between papers. */
  pause(): Promise<void>;
}

export interface OriginalityState {
  running: boolean;
  /** What is happening, or what the last run found ('' before any). */
  status: string;
}

const PREFIX = 'Originality: ';
/** OpenAlex takes this many DOIs in one filter, safely. */
const DOIS = 50;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const nameOf = (authors: string, year: string, title: string) =>
  `${authors || `“${title}”`} ${year}`.trim();

export class Originality {
  readonly store = new Store<OriginalityState>({ running: false, status: '' });
  private deps: OriginalityDeps;
  private abort: AbortController | null = null;
  private documentId: string | null = null;

  constructor(deps: OriginalityDeps) {
    this.deps = deps;
  }

  /** Another document is open: a run on the last one ends, unreported. */
  documentChanged(id: string) {
    if (id === this.documentId) return;
    this.documentId = id;
    this.abort?.abort();
    this.abort = null;
    this.store.setState({ running: false, status: '' });
  }

  stop() {
    this.abort?.abort();
  }

  /** Returns what it reports at the end. */
  async run(): Promise<string> {
    if (this.abort) return 'The originality is being checked already.';
    const abort = new AbortController();
    this.abort = abort;
    this.documentId = this.deps.document().id;
    const report = (state: Partial<OriginalityState>) => {
      // A run whose document was closed says nothing.
      if (this.abort === abort) this.store.setState(state);
    };
    report({ running: true, status: 'Reading your papers…' });
    let status: string;
    try {
      status = await this.check(abort.signal, (s) => report({ status: s }));
    } catch (e) {
      status = `Stopped: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, '')}.`;
    }
    report({ running: false, status });
    if (this.abort === abort) this.abort = null;
    return status;
  }

  private async check(
    signal: AbortSignal,
    say: (status: string) => void
  ): Promise<string> {
    const { id, source } = this.deps.document();
    const papers = await this.deps.papers();
    const { abstracts, problem } = await this.abstracts(
      source,
      new Set(papers.map((p) => p.key.toLowerCase())),
      signal
    );
    const texts: OtherText[] = [
      ...papers.map((p) => ({
        key: p.key,
        name: nameOf(p.authors, p.year, p.title),
        passages: p.passages,
      })),
      ...abstracts,
    ];
    if (signal.aborted) return 'Stopped.';
    if (!texts.length)
      return `There is nothing to compare with yet. Click “Index my papers” in References, so that the papers you have are read.${problem}`;
    const manuscript = new Manuscript(source);
    const found: Overlap[] = [];
    for (const [i, text] of texts.entries()) {
      say(`Comparing with paper ${i + 1} of ${texts.length}…`);
      found.push(...manuscript.compare(text));
      await this.deps.pause();
      if (signal.aborted) return 'Stopped.';
    }
    const now = this.deps.document();
    if (now.id !== id || now.source !== source)
      return 'The text changed meanwhile, so nothing was noted. Try again.';
    const raised = await this.comment(source, withoutRepeats(found));
    const full = papers.filter((p) => p.basis === 'text').length;
    return `Compared with ${count(texts.length, 'paper')}, ${full} with ${full === 1 ? 'its' : 'their'} full text: ${raised ? `${count(raised, 'passage')} to look at` : 'no shared passages that aren’t quoted and cited'}.${problem}`;
  }

  /** Abstracts for the cited works the index lacks, and of related papers. */
  private async abstracts(
    source: string,
    indexed: ReadonlySet<string>,
    signal: AbortSignal
  ): Promise<{ abstracts: OtherText[]; problem: string }> {
    const keys = new Set(citeKeyRanges(source).map((k) => k.key.toLowerCase()));
    const works = [...keys]
      .filter((k) => !indexed.has(k))
      .map((k) => workFor(this.deps.sources(), k))
      .filter((w): w is Work => !!w);
    const abstracts: OtherText[] = [];
    const add = (key: string, name: string, abstract: string) => {
      if (abstract)
        abstracts.push({ key, name, passages: splitPassages(abstract, null) });
    };
    for (const w of works)
      add(w.key, nameOf(w.authors, w.year, w.title), w.abstract);
    const wanted = new Map(
      works
        .filter((w) => !w.abstract && w.doi && !/[,|]/.test(w.doi))
        .map((w) => [w.doi.toLowerCase(), w])
    );
    const dois = [...wanted.keys()];
    let problem = '';
    for (let i = 0; i < dois.length && !signal.aborted; i += DOIS)
      try {
        const index = openAlexByDoi(dois.slice(i, i + DOIS), this.deps.keys());
        const res = await this.deps.fetch(index.url, {
          signal,
          credentials: 'omit',
        });
        if (!res.ok) throw new Error(String(res.status));
        for (const p of index.parse(await res.json())) {
          const w = wanted.get(p.doi.toLowerCase());
          if (w) add(w.key, nameOf(w.authors, w.year, w.title), p.abstract);
        }
      } catch {
        if (!signal.aborted)
          problem =
            ' OpenAlex didn’t answer, so some cited works’ abstracts are missing.';
        break;
      }
    for (const p of this.deps.related())
      if (!wanted.has(p.doi.toLowerCase()))
        add('', nameOf(shortNames(p.authors), p.year, p.title), p.abstract);
    return { abstracts, problem };
  }

  /** A comment on each, once; our comments that no longer hold go. */
  private async comment(source: string, found: Overlap[]): Promise<number> {
    const { comments } = this.deps;
    const ours = comments.store
      .getState()
      .threads.filter(
        (t) =>
          t.openedBy === 'assistant' && t.messages[0].text.startsWith(PREFIX)
      );
    const kept = new Set<string>();
    let raised = 0;
    for (const o of found) {
      const text = advice(o);
      if (!text) continue;
      const there = threadsIn(ours, o);
      there.forEach((t) => kept.add(t.id));
      // One the author has resolved has been dealt with.
      if (there.some((t) => t.status === 'resolved')) continue;
      raised++;
      if (there.length) continue;
      await comments.add(
        { start: o.start, end: o.end, quote: source.slice(o.start, o.end) },
        `${PREFIX}${text}`,
        'assistant'
      );
    }
    for (const t of ours)
      if (t.status === 'open' && !kept.has(t.id))
        await comments.resolve(t.id, true, 'assistant');
    return raised;
  }
}
