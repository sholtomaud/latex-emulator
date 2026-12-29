/**
 * Find papers (ADR 0057): a question asked of the open indexes, ranked by
 * its words, or searched for and screened by the author's chosen model.
 * Everything it touches is passed in, so this is tested in Node.
 */
import { Store } from '../core/store.ts';
import { findPapers, keywords, rankByWords } from './find.ts';
import type { IndexKeys } from './indexes.ts';
import type { Paper } from './paper.ts';
import {
  QUERIES_SYSTEM,
  SCREEN_SYSTEM,
  parseQueries,
  parseScreen,
  questionMessage,
  screenMessage,
} from './screen.ts';

export interface FinderDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  keys(): IndexKeys;
  /** The model's name, for messages. */
  model(): string;
  /** The model's answer; throws when it fails or is stopped. */
  ask(system: string, message: string, signal: AbortSignal): Promise<string>;
  /** Put a paper in the library; why it couldn't be, or '' when it is. */
  add(paper: Paper): Promise<string>;
  /** Put it in Zotero; `existed`: it was there. */
  addToZotero(
    paper: Paper
  ): Promise<{ ok: true; existed: boolean } | { ok: false; message: string }>;
}

export interface FoundPaper {
  paper: Paper;
  /** 0 to 100. */
  relevance: number;
  /** Why the model thinks so ('' when it didn't say). */
  why: string;
  /** On the short list; the rest is shown on request. */
  short: boolean;
}

export interface FinderState {
  running: boolean;
  status: string;
  results: FoundPaper[];
  /** The paper being added. */
  adding: Paper | null;
  /** The papers put in Zotero, or found there, since the app opened. */
  inZotero: Paper[];
}

/** Papers the model reads for one question. */
const SCREENED = 24;
/** Relevance that earns a place on the short list. */
const WORTH_READING = 50;
/** The short list's length, and the whole list's. */
const SHORT = 10;
const ALL = 40;

const count = (n: number) => `${n} paper${n === 1 ? '' : 's'}`;

export class PaperFinder {
  readonly store = new Store<FinderState>({
    running: false,
    status: '',
    results: [],
    adding: null,
    inZotero: [],
  });
  private deps: FinderDeps;
  private abort: AbortController | null = null;

  constructor(deps: FinderDeps) {
    this.deps = deps;
  }

  stop() {
    if (!this.abort) return;
    this.abort.abort();
    this.abort = null;
    this.store.setState({ running: false, status: 'Stopped.' });
  }

  /** `useModel`: let it word the searches and screen what they find. */
  async search(question: string, useModel: boolean): Promise<void> {
    this.abort?.abort();
    this.abort = null;
    if (!question.trim()) {
      this.store.setState({ running: false, status: 'Type a question first.' });
      return;
    }
    const abort = new AbortController();
    this.abort = abort;
    // A search that was stopped or replaced says nothing more.
    const report = (state: Partial<FinderState>) => {
      if (this.abort === abort) this.store.setState(state);
    };
    report({ running: true, status: 'Searching…', results: [] });
    const { results, status } = await this.run(
      question,
      useModel,
      abort.signal,
      report
    );
    report({ running: false, results, status });
    if (this.abort === abort) this.abort = null;
  }

  private async run(
    question: string,
    useModel: boolean,
    signal: AbortSignal,
    report: (state: Partial<FinderState>) => void
  ): Promise<Pick<FinderState, 'results' | 'status'>> {
    let modelError = '';
    const ask = async (system: string, message: string) => {
      if (!useModel || modelError || signal.aborted) return '';
      try {
        return await this.deps.ask(system, message, signal);
      } catch (e) {
        modelError = e instanceof Error ? e.message : String(e);
        return '';
      }
    };
    const planned = parseQueries(
      await ask(QUERIES_SYSTEM, questionMessage(question))
    );
    const { papers, problems } = await findPapers(
      planned.length ? planned : [keywords(question)],
      { fetch: this.deps.fetch, signal, keys: this.deps.keys() }
    );
    const failed = problems.length ? ` ${problems.join('. ')}.` : '';
    if (!papers.length)
      return {
        results: [],
        status: problems.length
          ? `${problems.length >= 3 ? 'No index answered.' : 'No papers found.'}${failed}`
          : 'No papers found. Try other words.',
      };

    const ranked: FoundPaper[] = rankByWords(question, papers)
      .slice(0, ALL)
      .map((r, i) => ({ ...r, why: '', short: i < SHORT }));
    const byWords = (note = '') => ({
      results: ranked,
      status: `${count(papers.length)} found, ranked by the words of your question.${note}${failed}`,
    });
    if (!useModel) return byWords();
    if (!modelError)
      report({
        results: ranked,
        status: `${count(papers.length)} found. ${this.deps.model()} is screening them…`,
      });
    const read = ranked.slice(0, SCREENED);
    const judged = parseScreen(
      await ask(
        SCREEN_SYSTEM,
        screenMessage(
          question,
          read.map((r) => r.paper)
        )
      ),
      read.length
    );
    if (!judged.size)
      return byWords(
        ` ${this.deps.model()} couldn’t screen them: ${(modelError || 'its answer could not be read').replace(/\.$/, '')}.`
      );
    const screened = ranked
      .map((r, i) => {
        const j = judged.get(i);
        return j ? { ...r, ...j, judged: true } : { ...r, judged: false };
      })
      .sort(
        (a, b) =>
          Number(a.paper.retracted) - Number(b.paper.retracted) ||
          Number(b.judged) - Number(a.judged) ||
          b.relevance - a.relevance
      )
      .map(({ judged: seen, ...r }, i) => ({
        ...r,
        short:
          seen &&
          i < SHORT &&
          r.relevance >= WORTH_READING &&
          !r.paper.retracted,
      }));
    const worth = screened.filter((r) => r.short).length;
    return {
      results: screened,
      status: `${worth ? `${worth} of the ${count(papers.length)} found look${worth === 1 ? 's' : ''}` : `None of the ${count(papers.length)} found looks`} worth reading.${failed}`,
    };
  }

  /** To the library, and with `zotero` to Zotero too. */
  async add(paper: Paper, zotero: boolean): Promise<void> {
    await this.whileAdding(paper, async () => {
      const problem = await this.deps.add(paper);
      if (problem) this.store.setState({ status: problem });
      else if (zotero) await this.toZotero(paper);
    });
  }

  async addToZotero(paper: Paper): Promise<void> {
    await this.whileAdding(paper, () => this.toZotero(paper));
  }

  private async toZotero(paper: Paper): Promise<void> {
    const r = await this.deps.addToZotero(paper);
    if (!r.ok) {
      this.store.setState({ status: `Not added to Zotero: ${r.message}` });
      return;
    }
    this.store.setState({
      inZotero: [...this.store.getState().inZotero, paper],
      status: r.existed
        ? `“${paper.title}” was already in Zotero.`
        : `Added “${paper.title}” to Zotero.`,
    });
  }

  /** One at a time. */
  private async whileAdding(
    paper: Paper,
    work: () => Promise<void>
  ): Promise<void> {
    if (this.store.getState().adding) return;
    this.store.setState({ adding: paper });
    try {
      await work();
    } finally {
      this.store.setState({ adding: null });
    }
  }
}
