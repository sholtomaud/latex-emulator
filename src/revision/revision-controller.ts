/**
 * The open document's revision (ADR 0044): the two versions compared, what
 * changed between them, and the reviewers' points with their replies.
 * Storage, rendering and the model are passed in, so this is tested in
 * Node; revision-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import type { VersionMeta } from '../workspace/workspace.ts';
import { DRAFT_SYSTEM, draftMessage, draftOf } from './draft.ts';
import { responseLetter } from './letter.ts';
import { findPassage } from './passages.ts';
import type { Passage, PassageRef } from './passages.ts';
import { parseRevision, roundOf } from './revision.ts';
import type { Point, RevisionRecord } from './revision.ts';

export interface RevisionStore {
  get(documentId: string): Promise<unknown>;
  put(record: RevisionRecord): Promise<void>;
  delete(documentId: string): Promise<void>;
  /** The documents that have one. */
  ids(): Promise<string[]>;
}

export class MemoryRevisions implements RevisionStore {
  private map = new Map<string, RevisionRecord>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(record: RevisionRecord) {
    this.map.set(record.documentId, record);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
  async ids() {
    return [...this.map.keys()];
  }
}

/** The current text, and it without its tracked changes. */
export const CURRENT = 'current';
export const UNTRACKED = 'untracked';

export interface RevisionDeps {
  store: RevisionStore;
  newId: () => string;
  now: () => number;
  /** The text of a version, or of CURRENT or UNTRACKED; null if it's gone. */
  source: (version: string) => string | null;
  /** What changed between two texts. */
  compare: (from: string, to: string) => Promise<Passage[]>;
  title: (source: string) => string;
  /** Why the assistant can't be asked now; null when it can. */
  problem: () => string | null;
  ask: (
    system: string,
    message: string,
    signal: AbortSignal
  ) => Promise<string>;
}

export interface RevisionState {
  documentId: string | null;
  from: string;
  to: string;
  passages: Passage[];
  /** The points of the round shown. */
  points: Point[];
  round: number;
  /** How many review rounds there have been. */
  rounds: number;
  /** The point a reply is being drafted for. */
  drafting: string | null;
  /** Why something couldn't be done ('' when nothing to say). */
  problem: string;
}

/**
 * What a revision is usually compared with: the version sent to the
 * journal, or else the latest one, or else the text before its changes.
 * `versions` are newest first.
 */
export function defaultBase(versions: VersionMeta[], tracked: boolean): string {
  const sent = versions.find((v) => /submitted|review/i.test(v.label ?? ''));
  return (sent ?? versions[0])?.id ?? (tracked ? UNTRACKED : '');
}

export class RevisionController {
  readonly store = new Store<RevisionState>({
    documentId: null,
    from: '',
    to: CURRENT,
    passages: [],
    points: [],
    round: 1,
    rounds: 1,
    drafting: null,
    problem: '',
  });
  private deps: RevisionDeps;
  /** Every round's points. */
  private every: Point[] = [];
  private asking: AbortController | null = null;
  /** Saves are written one after another. */
  private saving: Promise<void> = Promise.resolve();

  constructor(deps: RevisionDeps) {
    this.deps = deps;
  }

  async open(documentId: string, from: string): Promise<void> {
    if (this.store.getState().documentId !== documentId) {
      this.stop();
      this.every = [];
      this.store.setState({ documentId, passages: [] });
      this.showRound(1, 1);
      const record = parseRevision(await this.deps.store.get(documentId));
      if (this.store.getState().documentId !== documentId) return;
      this.every = record?.points ?? [];
      const rounds = Math.max(1, ...this.every.map(roundOf));
      this.showRound(rounds, rounds);
    }
    await this.choose(from, CURRENT);
  }

  /** Show another round's points, or start a round after the last. */
  showRound(round: number, rounds = this.store.getState().rounds) {
    this.stop();
    this.store.setState({
      round,
      rounds: Math.max(round, rounds),
      points: this.every.filter((p) => roundOf(p) === round),
    });
  }

  /** The last round's points, and how many have no reply, of any document. */
  async count(documentId: string): Promise<{ points: number; left: number }> {
    await this.saving.catch(() => {});
    const all = parseRevision(await this.deps.store.get(documentId))?.points;
    const last = Math.max(1, ...(all ?? []).map(roundOf));
    const points = (all ?? []).filter((p) => roundOf(p) === last);
    return {
      points: points.length,
      left: points.filter((p) => !p.reply.trim()).length,
    };
  }

  /** Compare these two. */
  async choose(from: string, to: string): Promise<void> {
    this.store.setState({ from, to, problem: '' });
    const [a, b] = this.sources() ?? [];
    const passages =
      a === undefined || b === undefined ? [] : await this.deps.compare(a, b);
    const now = this.store.getState();
    if (now.from === from && now.to === to) this.store.setState({ passages });
  }

  /** The two texts, or null when one is missing. */
  sources(): [string, string] | null {
    const { from, to } = this.store.getState();
    const [a, b] = [this.deps.source(from), this.deps.source(to)];
    return a === null || b === null ? null : [a, b];
  }

  /** Add points, leaving out any that are there already. */
  async add(found: Pick<Point, 'reviewer' | 'text'>[]): Promise<number> {
    const { points, round } = this.store.getState();
    const key = (p: Pick<Point, 'reviewer' | 'text'>) =>
      `${p.reviewer}\n${p.text}`;
    const have = new Set(points.map(key));
    const added = found
      .filter((p) => p.text.trim() && !have.has(key(p)))
      .map((p) => ({
        ...p,
        id: this.deps.newId(),
        reply: '',
        changes: [],
        ...(round > 1 ? { round } : {}),
      }));
    if (added.length) await this.save([...points, ...added]);
    return added.length;
  }

  async remove(id: string): Promise<void> {
    await this.save(this.store.getState().points.filter((p) => p.id !== id));
  }

  async reply(id: string, reply: string): Promise<void> {
    await this.edit(id, (p) => ({ ...p, reply }));
  }

  /** Say who is answering a point ('' for nobody in particular). */
  async assign(id: string, name: string): Promise<void> {
    await this.edit(id, (p) => {
      const { who: _was, ...rest } = p;
      const who = name.trim();
      return who ? { ...rest, who } : rest;
    });
  }

  /** Say that a change answers a point, or no longer does. */
  async link(id: string, change: PassageRef, on: boolean): Promise<void> {
    const { passages } = this.store.getState();
    const target = findPassage(passages, change);
    await this.edit(id, (p) => ({
      ...p,
      changes: [
        ...p.changes.filter((c) => findPassage(passages, c) !== target),
        ...(on ? [{ old: change.old, text: change.text }] : []),
      ],
    }));
  }

  /** The passages linked to a point, in document order. */
  linked(point: Point): Passage[] {
    const { passages } = this.store.getState();
    const found = new Set(point.changes.map((c) => findPassage(passages, c)));
    return passages.filter((p) => found.has(p));
  }

  /** Have the assistant draft a reply, over any notes there. */
  async draft(id: string): Promise<void> {
    const point = this.store.getState().points.find((p) => p.id === id);
    if (!point) return;
    const problem = this.deps.problem();
    if (problem) {
      this.store.setState({ problem });
      return;
    }
    this.stop();
    const asking = (this.asking = new AbortController());
    this.store.setState({ drafting: id, problem: '' });
    try {
      const answer = draftOf(
        await this.deps.ask(
          DRAFT_SYSTEM,
          draftMessage(
            point,
            this.linked(point),
            this.store.getState().passages
          ),
          asking.signal
        )
      );
      if (asking.signal.aborted) return;
      if (answer) await this.reply(id, answer);
      else this.store.setState({ problem: 'The assistant sent no reply.' });
    } catch (e) {
      if (!asking.signal.aborted)
        this.store.setState({
          problem: e instanceof Error ? e.message : String(e),
        });
    } finally {
      if (this.asking === asking) {
        this.asking = null;
        this.store.setState({ drafting: null });
      }
    }
  }

  stop() {
    this.asking?.abort();
    this.asking = null;
    if (this.store.getState().drafting) this.store.setState({ drafting: null });
  }

  /** The response letter as LaTeX. */
  letter(): string {
    const { points, passages } = this.store.getState();
    return responseLetter({
      title: this.deps.title(this.sources()?.[1] ?? ''),
      points,
      passages,
      date: new Date(this.deps.now()),
    });
  }

  /** Forget the revisions of documents that aren't there any more. */
  async keepOnly(documentIds: string[]): Promise<void> {
    const have = new Set(documentIds);
    for (const id of await this.deps.store.ids())
      if (!have.has(id)) await this.deps.store.delete(id);
  }

  private edit(id: string, change: (p: Point) => Point): Promise<void> {
    return this.save(
      this.store.getState().points.map((p) => (p.id === id ? change(p) : p))
    );
  }

  private save(points: Point[]): Promise<void> {
    const { documentId, round } = this.store.getState();
    this.every = [...this.every.filter((p) => roundOf(p) !== round), ...points];
    this.store.setState({ points });
    if (!documentId) return Promise.resolve();
    const record = {
      documentId,
      points: this.every,
      updatedAt: this.deps.now(),
    };
    return (this.saving = this.saving
      .catch(() => {})
      .then(() => this.deps.store.put(record)));
  }
}
