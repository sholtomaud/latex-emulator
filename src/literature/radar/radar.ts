/**
 * The related-work radar (ADR 0058): once switched on for a document, it
 * looks for work close to what the document argues, again after a pause
 * when that changes. Everything it touches is passed in, so this is
 * tested in Node.
 */
import { Store } from '../../core/store.ts';
import { findPapers, rankByWords } from '../find.ts';
import { INDEXES, openAlexAfter } from '../indexes.ts';
import type { IndexKeys } from '../indexes.ts';
import { bareTitle } from '../paper.ts';
import type { Paper } from '../paper.ts';
import {
  COMPARE_SYSTEM,
  RADAR_QUERIES_SYSTEM,
  compareMessage,
  draftMessage,
  parseComparison,
  radarQueries,
} from './compare.ts';
import type { Compared } from './compare.ts';
import { activePeople } from './people.ts';
import type { People } from './people.ts';
import { findMaterials } from './replication.ts';
import type { Material } from './replication.ts';
import { topicOf, topicQueries } from './topic.ts';
import type { Topic } from './topic.ts';

export interface RadarDeps {
  /** The open document's text. */
  source(): string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  keys(): IndexKeys;
  /** Why the model can't read the document now, or null. */
  modelProblem(): string | null;
  model(): string;
  ask(system: string, message: string, signal: AbortSignal): Promise<string>;
  now(): number;
  /** Run it after a while; returns how to call it off. */
  later(run: () => void, ms: number): () => void;
  readPref(key: string): string | null;
  writePref(key: string, value: string): void;
}

export const STANCES = ['new', 'replication', 'extension'] as const;
export type Stance = (typeof STANCES)[number];

export interface RelatedPaper extends Compared {
  paper: Paper;
}

export interface RadarState {
  documentId: string | null;
  /** Look again as the document changes. */
  on: boolean;
  /** What the author says the paper is. */
  stance: Stance;
  running: boolean;
  status: string;
  /** The searches the last look sent. */
  searched: string[];
  found: RelatedPaper[];
  /** The model compared them; else they are only close by their words. */
  judged: boolean;
  people: People;
  /** The study being repeated or extended; its materials once looked for. */
  original: {
    paper: Paper;
    materials: Material[] | null;
    failed: boolean;
  } | null;
}

const PREF = 'related-work';
/** Edits pause this long before it looks again, and it looks this rarely. */
const PAUSE = 60_000;
const REST = 10 * 60_000;
/** Papers the model compares, and papers shown. */
const COMPARED = 16;
const SHOWN = 12;
/** "Lately", in years. */
const RECENT = 2;

const nothing = {
  running: false,
  status: '',
  searched: [],
  found: [],
  judged: false,
  people: { groups: 0, people: [] },
  original: null,
} satisfies Partial<RadarState>;

type Saved = Record<string, { on?: boolean; stance?: Stance }>;

export class Radar {
  readonly store = new Store<RadarState>({
    documentId: null,
    on: false,
    stance: 'new',
    ...nothing,
  });
  private deps: RadarDeps;
  private abort: AbortController | null = null;
  private running: Promise<void> = Promise.resolve();
  private cancel: (() => void) | null = null;
  /** The topic last looked for, and when. */
  private last: { topic: string; at: number } | null = null;

  constructor(deps: RadarDeps) {
    this.deps = deps;
  }

  /** Settles when a look that is under way ends. */
  idle(): Promise<void> {
    return this.running;
  }

  private saved(): Saved {
    try {
      const v: unknown = JSON.parse(this.deps.readPref(PREF) ?? '{}');
      return v && typeof v === 'object' ? (v as Saved) : {};
    } catch {
      return {};
    }
  }

  private save() {
    const { documentId, on, stance } = this.store.getState();
    if (documentId)
      this.deps.writePref(
        PREF,
        JSON.stringify({ ...this.saved(), [documentId]: { on, stance } })
      );
  }

  /** Another document is open. */
  follow(documentId: string, source: string) {
    if (documentId === this.store.getState().documentId) return;
    this.halt();
    this.last = null;
    const { on, stance } = this.saved()[documentId] ?? {};
    this.store.setState({
      ...nothing,
      documentId,
      on: on === true,
      stance: STANCES.includes(stance!)
        ? stance
        : topicOf(source).replication
          ? 'replication'
          : 'new',
    });
    this.documentEdited();
  }

  private halt() {
    this.cancel?.();
    this.cancel = null;
    this.abort?.abort();
    this.abort = null;
  }

  setOn(on: boolean) {
    this.store.setState({ on });
    this.save();
    if (on) void this.look();
    else {
      this.cancel?.();
      this.cancel = null;
    }
  }

  setStance(stance: Stance) {
    this.store.setState({
      stance,
      ...(stance === 'new' ? { original: null } : {}),
    });
    this.save();
  }

  stop() {
    if (!this.abort) return;
    this.halt();
    this.store.setState({ running: false, status: 'Stopped.' });
  }

  documentEdited(wait = PAUSE) {
    if (!this.store.getState().on) return;
    this.cancel?.();
    this.cancel = this.deps.later(() => {
      this.cancel = null;
      const topic = topicOf(this.deps.source());
      if (!topicQueries(topic).length) return;
      if (JSON.stringify(topic) === this.last?.topic) return;
      const rest = this.last ? this.last.at + REST - this.deps.now() : 0;
      if (rest > 0) this.documentEdited(rest);
      else void this.look();
    }, wait);
  }

  /** Look now. */
  look(): Promise<void> {
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    this.running = this.run(abort).finally(() => {
      if (this.abort === abort) this.abort = null;
    });
    return this.running;
  }

  private async run(abort: AbortController): Promise<void> {
    const topic = topicOf(this.deps.source());
    // One that was stopped, or whose document was closed, says nothing.
    const report = (state: Partial<RadarState>) => {
      if (this.abort === abort) this.store.setState(state);
    };
    this.last = { topic: JSON.stringify(topic), at: this.deps.now() };
    const words = topicQueries(topic);
    if (!words.length) {
      report({
        ...nothing,
        status: 'Give the document a title or an abstract first.',
      });
      return;
    }
    report({ running: true, status: 'Looking for related work…' });

    let problem = this.deps.modelProblem();
    const ask = async (system: string, message: string) => {
      if (problem || abort.signal.aborted) return '';
      try {
        return await this.deps.ask(system, message, abort.signal);
      } catch (e) {
        problem = `${this.deps.model()} couldn’t compare them: ${e instanceof Error ? e.message : String(e)}`;
        return '';
      }
    };
    const planned = radarQueries(
      await ask(RADAR_QUERIES_SYSTEM, draftMessage(topic))
    );
    const searched = planned.length ? planned : words;
    const thisYear = new Date(this.deps.now()).getUTCFullYear();
    const { papers, problems } = await findPapers(searched, {
      fetch: this.deps.fetch,
      signal: abort.signal,
      keys: this.deps.keys(),
      indexes: [...INDEXES, openAlexAfter(thisYear - RECENT)],
    });
    const ranked = rankByWords(
      `${topic.title} ${topic.abstract}`,
      papers.filter((p) => !isOwn(p, topic) && !p.retracted)
    )
      .slice(0, COMPARED)
      .map((r) => r.paper);
    const compared = ranked.length
      ? parseComparison(
          await ask(COMPARE_SYSTEM, compareMessage(topic, ranked)),
          ranked
        )
      : new Map<number, Compared>();
    const judged = compared.size > 0;
    const all: RelatedPaper[] = ranked.map((paper, i) => ({
      paper,
      ...(compared.get(i) ?? {
        relation: judged ? 'other' : 'near',
        quote: '',
        why: '',
      }),
    }));
    const found = [
      ...all.filter((f) => f.relation === 'same'),
      ...all.filter((f) => f.relation === 'near'),
    ].slice(0, SHOWN);
    const said = found.filter((f) => f.relation === 'same').length;
    const n = found.length;
    report({
      running: false,
      searched,
      found,
      judged,
      people: activePeople(
        found.map((f) => f.paper),
        { since: thisYear - RECENT + 1, not: topic.authors }
      ),
      status: [
        !n
          ? 'Nothing close to it found.'
          : judged
            ? `${n} paper${n === 1 ? '' : 's'} close to yours${said ? `; ${said} already report${said === 1 ? 's' : ''} much the same` : ''}.`
            : `${n} paper${n === 1 ? '' : 's'} close to yours by ${n === 1 ? 'its' : 'their'} words.`,
        problems.length ? `${problems.join('. ')}.` : '',
        n && !judged
          ? (problem ?? `${this.deps.model()}’s comparison could not be read.`)
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    });
  }

  /** The overlap is intended: this is the study it repeats. */
  async replicate(paper: Paper): Promise<void> {
    if (this.store.getState().stance === 'new') this.setStance('replication');
    this.store.setState({
      original: { paper, materials: null, failed: false },
    });
    const got = await findMaterials(
      paper,
      this.deps.fetch,
      AbortSignal.timeout(20_000)
    );
    if (this.store.getState().original?.paper === paper)
      this.store.setState({ original: { paper, ...got } });
  }
}

/** The document itself, already out as a preprint. */
function isOwn(p: Paper, topic: Topic): boolean {
  const last = (name: string) => bareTitle(name.split(/\s+/).at(-1) ?? '');
  const own = topic.authors.map(last);
  return (
    bareTitle(p.title) === bareTitle(topic.title) &&
    p.authors.some((a) => own.includes(last(a.name)))
  );
}
