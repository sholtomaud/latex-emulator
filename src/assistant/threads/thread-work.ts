/**
 * Approve, Reply and Reject on the assistant's comments (ADR 0083): what
 * the author decided goes into the thread, and the assistant is asked to
 * make the change or to answer, one thread at a time in the order asked.
 * The model work is passed in, so this is tested in Node;
 * thread-work-service.ts wires it to the browser.
 */
import { Store } from '../../core/store.ts';
import type { CommentsController } from '../../comments/comments-controller.ts';
import { canFinish, hasAssistant, roleIn } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';

/** The author approved its suggestion, or replied to it. */
export type ThreadAsk = 'approve' | 'reply';

export interface ThreadJob {
  ask: ThreadAsk;
  /** The thread as it is when the work starts. */
  thread: Thread;
}

export interface ThreadAnswer {
  /** What to say in the thread. */
  text: string;
  /** Changes made to the text, also when it then failed. */
  edits: number;
  /** It is finished with the thread: nothing left to decide (ADR 0098). */
  done?: boolean;
  /** Why it failed ('' when it didn't). */
  error: string;
}

export interface ThreadWorkDeps {
  comments: CommentsController;
  /** Why the assistant can't be asked now, or null. */
  problem(): string | null;
  /** Never throws: a failure is in the answer. */
  answer(job: ThreadJob, signal: AbortSignal): Promise<ThreadAnswer>;
}

export type ThreadStatus = 'waiting' | 'working';

export interface ThreadWorkState {
  status: Record<string, ThreadStatus>;
  problems: Record<string, string>;
}

/** “Approved.”, or with what the author typed. */
export const decided = (what: string, more: string) =>
  more.trim() ? `${what}: ${more.trim()}` : `${what}.`;

export class ThreadWork {
  readonly store = new Store<ThreadWorkState>({ status: {}, problems: {} });
  private deps: ThreadWorkDeps;
  private queue: { id: string; ask: ThreadAsk }[] = [];
  private current: { id: string; abort: AbortController } | null = null;
  /** What failed, to try again. */
  private failed = new Map<string, ThreadAsk>();
  private documentId: string | null;

  constructor(deps: ThreadWorkDeps) {
    this.deps = deps;
    this.documentId = deps.comments.store.getState().documentId;
    deps.comments.store.addEventListener('change', () => {
      const { documentId } = deps.comments.store.getState();
      if (documentId === this.documentId) return;
      this.documentId = documentId;
      this.queue = [];
      this.failed.clear();
      this.current?.abort.abort();
      this.current = null;
      this.store.setState({ status: {}, problems: {} });
    });
  }

  status(id: string): ThreadStatus | null {
    return this.store.getState().status[id] ?? null;
  }

  /** Why the assistant didn't answer in a thread ('' when it did). */
  problem(id: string): string {
    return this.store.getState().problems[id] ?? '';
  }

  /**
   * Have the assistant make the change it suggested. False, with the
   * reason in problem(), when it can't be asked: nothing is approved then.
   */
  approve(id: string, more: string, what = 'Approved'): boolean {
    if (!this.possible(id, 'approve')) return false;
    const text = decided(what, more);
    // Approved again after a failure: said once.
    if (this.thread(id)?.messages.at(-1)?.text !== text)
      void this.deps.comments.reply(id, 'you', text);
    this.ask(id, 'approve');
    return true;
  }

  /** Reply; the assistant answers in an open thread it takes part in. */
  reply(id: string, text: string) {
    if (!text.trim()) return;
    void this.deps.comments.reply(id, 'you', text);
    const thread = this.thread(id);
    if (!thread || thread.status !== 'open' || !hasAssistant(thread)) return;
    if (this.possible(id, 'reply')) this.ask(id, 'reply');
  }

  /** Decline the suggestion: the thread closes, and nobody is asked. */
  async reject(id: string, why: string) {
    this.stop(id);
    this.settle(id, '');
    const { comments } = this.deps;
    await comments.reply(id, 'you', decided('Rejected', why));
    await comments.resolve(id, true, 'you');
  }

  /** Show why something couldn't be done ('' when it was). */
  say(id: string, problem: string) {
    this.settle(id, problem);
  }

  /** There is something to ask again. */
  canRetry(id: string): boolean {
    return this.failed.has(id);
  }

  /** Ask again what failed. */
  retry(id: string) {
    const ask = this.failed.get(id);
    if (ask && this.possible(id, ask)) this.ask(id, ask);
  }

  stop(id: string) {
    this.queue = this.queue.filter((j) => j.id !== id);
    if (this.current?.id === id) {
      this.current.abort.abort();
      this.current = null;
    }
    this.show();
    void this.next();
  }

  private thread(id: string) {
    return this.deps.comments.store.getState().threads.find((t) => t.id === id);
  }

  private possible(id: string, ask: ThreadAsk): boolean {
    const problem = this.deps.problem();
    if (problem) this.failed.set(id, ask);
    this.settle(id, problem ?? '');
    return !problem;
  }

  private settle(id: string, problem: string) {
    const { [id]: _, ...problems } = this.store.getState().problems;
    if (problem) problems[id] = problem;
    else this.failed.delete(id);
    this.store.setState({ problems });
  }

  private ask(id: string, ask: ThreadAsk) {
    this.queue.push({ id, ask });
    this.show();
    void this.next();
  }

  private show() {
    const status: Record<string, ThreadStatus> = {};
    for (const { id } of this.queue) status[id] = 'waiting';
    if (this.current) status[this.current.id] = 'working';
    this.store.setState({ status });
  }

  private async next(): Promise<void> {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    const { id, ask } = job;
    const thread = this.thread(id);
    if (!thread) return this.next();
    const abort = new AbortController();
    this.current = { id, abort };
    this.show();
    const { text, edits, done, error } = await this.deps.answer(
      { ask, thread },
      abort.signal
    );
    // Stopped, or another document was opened: stop() has gone on.
    if (abort.signal.aborted) return;
    this.current = null;
    if (error) {
      this.failed.set(id, ask);
      this.settle(id, error);
    }
    const say = error
      ? edits
        ? `I changed the text but didn’t finish: ${error}`
        : ''
      : text;
    // A change it made waits for the author, whatever it says of the thread.
    const finished = !!done && !error && !edits && canFinish(thread);
    if (say)
      await this.deps.comments.reply(id, roleIn(thread), say, edits, finished);
    this.show();
    await this.next();
  }
}
