/**
 * The open document's comment threads (ADR 0025): drafting one on a
 * selection, replies, resolving, and keeping anchors in step with edits.
 * Storage, ids and the clock are passed in, so this is tested in Node;
 * comments-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import { reanchor, shiftAnchor } from './anchors.ts';
import type { Role } from '../assistant/roles.ts';
import type { Anchor, Edit, Range } from './anchors.ts';
import {
  addMessage,
  newThread,
  parseThreads,
  setResolved,
  sortThreads,
} from './threads.ts';
import type { Author, PlannedSection, Thread, Voice } from './threads.ts';

/** Where threads are kept, per document. */
export interface ThreadStore {
  get(documentId: string): Promise<Thread[] | undefined>;
  put(documentId: string, threads: Thread[]): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryThreads implements ThreadStore {
  private map = new Map<string, Thread[]>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(id: string, threads: Thread[]) {
    this.map.set(id, threads);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
}

export interface CommentsDeps {
  store: ThreadStore;
  newId: () => string;
  now: () => number;
}

export interface CommentsState {
  documentId: string | null;
  /** The source the anchors refer to. */
  source: string;
  threads: Thread[];
  /** A comment being written on a selection, not yet a thread. */
  draft: Anchor | null;
  /** The thread to show (just made, or picked in the editor). */
  focus: string | null;
}

/** Saving after typing waits this long for a pause. */
const SAVE_DELAY = 500;

export class CommentsController {
  readonly store = new Store<CommentsState>({
    documentId: null,
    source: '',
    threads: [],
    draft: null,
    focus: null,
  });
  private deps: CommentsDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** A document whose stored threads are being replaced: don't save it. */
  private released: string | null = null;
  /** The last openDocument, until its stored threads are in. */
  private opening: Promise<void> = Promise.resolve();

  constructor(deps: CommentsDeps) {
    this.deps = deps;
  }

  /** Its text is gone: the anchor collapsed or its quote can't be found. */
  isLost(thread: Thread): boolean {
    return thread.anchor.start >= thread.anchor.end;
  }

  openDocument(documentId: string, source: string): Promise<void> {
    this.opening = this.load(documentId, source);
    return this.opening;
  }

  /**
   * Wait for the open document's threads to load; true if `documentId` is
   * the one open then (so threads added now aren't overwritten).
   */
  async ready(documentId: string): Promise<boolean> {
    let opening: Promise<void>;
    do {
      opening = this.opening;
      await opening;
    } while (opening !== this.opening);
    return this.store.getState().documentId === documentId;
  }

  private async load(documentId: string, source: string) {
    await this.flush();
    this.released = null;
    this.store.setState({
      documentId,
      source,
      threads: [],
      draft: null,
      focus: null,
    });
    const stored = parseThreads((await this.deps.store.get(documentId)) ?? []);
    if (this.store.getState().documentId !== documentId) return;
    this.store.setState({ threads: stored });
    this.sourceReplaced(source);
  }

  /** Comment on a selection: a draft until its first message is added. */
  startComment(range: Range) {
    const { source } = this.store.getState();
    if (range.end <= range.start) return;
    this.store.setState({
      draft: { ...range, quote: source.slice(range.start, range.end) },
    });
  }

  cancelDraft() {
    this.store.setState({ draft: null });
  }

  /** The draft becomes a thread, opened by `author`. */
  async addDraft(text: string, author: Author = 'you') {
    const { draft } = this.store.getState();
    if (!draft || !text.trim()) return;
    const thread = newThread({
      id: this.deps.newId(),
      anchor: draft,
      author,
      text,
      at: this.deps.now(),
    });
    await this.commit(sortThreads([...this.store.getState().threads, thread]), {
      draft: null,
      focus: thread.id,
    });
  }

  /** A thread on `anchor` straight away (the assistant's comments). */
  async add(
    anchor: Anchor,
    text: string,
    author: Voice,
    section?: PlannedSection
  ): Promise<Thread | null> {
    if (anchor.end <= anchor.start || !text.trim()) return null;
    const thread = newThread({
      id: this.deps.newId(),
      anchor,
      author,
      text,
      at: this.deps.now(),
      section,
    });
    await this.commit(sortThreads([...this.store.getState().threads, thread]));
    return thread;
  }

  /**
   * The author opens a discussion of the assistant's tracked change (ADR
   * 0092), which begins with what that did. Returns its id.
   */
  async discuss(
    change: string,
    anchor: Anchor,
    text: string,
    role?: Role
  ): Promise<string> {
    const thread: Thread = {
      ...newThread({
        id: this.deps.newId(),
        anchor,
        author: role ?? 'assistant',
        text,
        at: this.deps.now(),
      }),
      openedBy: 'you',
      change,
    };
    await this.commit(sortThreads([...this.store.getState().threads, thread]));
    return thread.id;
  }

  /**
   * A reviewer's comments from a shared link (ADR 0031), each a thread in
   * their name. Returns how many were added (empty ones are skipped).
   */
  async addReview(
    reviewer: string,
    items: { anchor: Anchor; text: string }[]
  ): Promise<number> {
    const added = items
      .filter((i) => i.anchor.end > i.anchor.start && i.text.trim())
      .map((i) =>
        newThread({
          id: this.deps.newId(),
          anchor: i.anchor,
          author: 'reviewer',
          name: reviewer,
          text: i.text,
          at: this.deps.now(),
        })
      );
    if (added.length)
      await this.commit(
        sortThreads([...this.store.getState().threads, ...added])
      );
    return added.length;
  }

  /**
   * Threads from a co-author's Word file (ADR 0045), with their replies.
   * One that is here already, from the same file, isn't added again.
   * Returns how many were.
   */
  async addThreads(
    items: {
      anchor: Range;
      resolved: boolean;
      messages: { name: string; at: number | null; text: string }[];
    }[]
  ): Promise<number> {
    const { source, threads } = this.store.getState();
    const now = this.deps.now();
    const keyOf = (m: { name?: string; text: string }) =>
      `${m.name ?? ''}\n${m.text.trim()}`;
    const known = new Set(threads.map((t) => keyOf(t.messages[0])));
    const added = items
      .filter((i) => i.messages.length && !known.has(keyOf(i.messages[0])))
      .map(({ anchor, resolved, messages }): Thread => ({
        id: this.deps.newId(),
        anchor: { ...anchor, quote: source.slice(anchor.start, anchor.end) },
        openedBy: 'reviewer',
        status: resolved ? 'resolved' : 'open',
        messages: messages.map((m) => ({
          author: 'reviewer',
          ...(m.name ? { name: m.name } : {}),
          text: m.text.trim(),
          at: m.at ?? now,
        })),
        updatedAt: now,
      }));
    if (added.length) await this.commit(sortThreads([...threads, ...added]));
    return added.length;
  }

  /** `edits`: the changes made to the text with it (ADR 0083). */
  /** `done`: the assistant has nothing more to suggest or ask there. */
  async reply(
    id: string,
    author: Voice,
    text: string,
    edits = 0,
    done = false
  ) {
    await this.update(id, (t) =>
      addMessage(t, author, text, this.deps.now(), edits, done)
    );
  }

  async resolve(id: string, resolved: boolean, who: Author) {
    await this.update(id, (t) =>
      setResolved(t, resolved, who, this.deps.now())
    );
  }

  /** Change threads otherwise: the plan's sections (ADR 0084). */
  async revise(change: (t: Thread) => Thread) {
    await this.commit(
      sortThreads(this.store.getState().threads.map((t) => change(t)))
    );
  }

  /** The threads after another device's are merged in (ADR 0103). */
  async merge(threads: Thread[]) {
    await this.commit(sortThreads(threads));
  }

  focus(id: string | null) {
    this.store.setState({ focus: id });
  }

  /**
   * Edits made in the editor, in the old text's offsets (as Monaco reports
   * them), and the text after them. Applied from the last, so earlier
   * offsets stay valid.
   */
  applyEdits(edits: Edit[], source: string) {
    const ordered = [...edits].sort((a, b) => b.offset - a.offset);
    const move = (a: Anchor): Anchor => {
      let r: Anchor = a;
      for (const e of ordered) r = shiftAnchor(r, e);
      return {
        ...r,
        quote: r.end > r.start ? source.slice(r.start, r.end) : a.quote,
      };
    };
    const { threads, draft } = this.store.getState();
    this.store.setState({
      source,
      threads: threads.map((t) => ({ ...t, anchor: move(t.anchor) })),
      draft: draft ? move(draft) : null,
    });
    this.saveLater();
  }

  /** The whole text changed outside the editor: find each thread again. */
  sourceReplaced(source: string) {
    const threads = this.store.getState().threads.map((t) => {
      const found = reanchor(source, t.anchor);
      const anchor = found
        ? { ...found, quote: t.anchor.quote }
        : { start: 0, end: 0, quote: t.anchor.quote };
      return { ...t, anchor };
    });
    this.store.setState({ source, threads: sortThreads(threads), draft: null });
    this.saveLater();
  }

  /** Save now (a pending save after typing, or before switching). */
  async flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { documentId, threads } = this.store.getState();
    if (documentId && documentId !== this.released)
      await this.deps.store.put(documentId, threads);
  }

  /**
   * Its stored threads are about to be replaced (a restore): save nothing
   * over them until the document is opened again.
   */
  release(documentId: string) {
    this.released = documentId;
  }

  async forget(documentId: string) {
    await this.deps.store.delete(documentId);
  }

  private saveLater() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private async update(id: string, change: (t: Thread) => Thread) {
    const threads = this.store
      .getState()
      .threads.map((t) => (t.id === id ? change(t) : t));
    await this.commit(sortThreads(threads));
  }

  private async commit(threads: Thread[], extra: Partial<CommentsState> = {}) {
    this.store.setState({ threads, ...extra });
    await this.flush();
  }
}
