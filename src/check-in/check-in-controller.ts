/**
 * When the assistant looks at how the document is tracking (ADR 0096). It
 * looks when the author pauses, at most once in GAP, while the page can be
 * seen. Looking costs nothing; the model is asked only if the author
 * switched that on, enough has changed since it was last asked, there is
 * something to choose between, and the request fits the limit. A failure
 * stops it until the author asks, so it can't spend by trying again. The
 * model, the stores and the clock are passed in.
 */
import { Store } from '../core/store.ts';
import { topItems } from '../focus/focus.ts';
import { budgetLine, mostTokens, reserve, settle } from './budget.ts';
import type { Ledger } from './budget.ts';
import { CHECK_IN_SYSTEM, digest, parseAdvice } from './digest.ts';
import type { Advice } from './digest.ts';
import { isMeaningful, progress, snapshot } from './progress.ts';
import type { Look, Snapshot } from './progress.ts';

/** The last time a model was asked about a document, and what it said. */
export interface CheckInRecord {
  at: number;
  seen: Snapshot;
  advice: Advice | null;
}

export interface CheckInStore {
  get(documentId: string): Promise<CheckInRecord | undefined>;
  put(documentId: string, record: CheckInRecord): Promise<void>;
}

export interface CheckInDeps {
  /** The open document as it is now; null: not all of it is worked out yet. */
  look(): { look: Look; goal: number | null } | null;
  /** Why the model can't be asked now (no key, may not read…), or null. */
  problem(): string | null;
  /** The provider charges for tokens: the limit applies. */
  paid(): boolean;
  /** The most tokens a reply can have. */
  replyCap(): number;
  ask(
    system: string,
    message: string,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number | null }>;
  records: CheckInStore;
  /** Run `fn` while no other tab reads or writes the ledger. */
  lock<T>(fn: () => T): Promise<T>;
  /** Read afresh each time: another tab may have spent some. */
  readLedger(): Ledger;
  writeLedger(ledger: Ledger): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface CheckInState {
  documentId: string | null;
  /** Asking the model is on for this document. */
  on: boolean;
  asking: boolean;
  advice: Advice | null;
  /** When the model was last asked; null: never. */
  askedAt: number | null;
  /** Why it didn't ask, or failed; '' when neither. */
  problem: string;
}

/** A pause in typing, and the least time between two requests, in ms. */
export const PAUSE = 60_000;
export const GAP = 30 * 60_000;

/** How long to wait when the document isn't all worked out yet. */
const SOON = 5_000;

/** With no more than these waiting, all of them show: nothing to choose. */
const SHOWN = 3;

export class CheckInController {
  readonly store = new Store<CheckInState>({
    documentId: null,
    on: false,
    asking: false,
    advice: null,
    askedAt: null,
    problem: '',
  });
  private deps: CheckInDeps;
  private record: CheckInRecord | null = null;
  private visible = true;
  private failed = false;
  private loaded = false;
  private lastEdit = 0;
  private timer: unknown = null;
  private abort: AbortController | null = null;

  constructor(deps: CheckInDeps) {
    this.deps = deps;
  }

  async openDocument(documentId: string, on: boolean) {
    this.abort?.abort();
    this.clearTimer();
    this.record = null;
    this.failed = false;
    this.loaded = false;
    this.lastEdit = this.deps.now();
    this.store.setState({
      documentId,
      on,
      asking: false,
      advice: null,
      askedAt: null,
      problem: '',
    });
    const record = await this.deps.records
      .get(documentId)
      .catch(() => undefined);
    if (this.store.getState().documentId !== documentId) return;
    this.record = record ?? null;
    this.loaded = true;
    this.store.setState({
      advice: record?.advice ?? null,
      askedAt: record?.at ?? null,
    });
    this.schedule();
  }

  /** The text, a comment or a tracked change was changed. */
  changed() {
    this.lastEdit = this.deps.now();
    this.schedule();
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.schedule();
  }

  /** Off: nothing more is sent, and a request on its way is stopped. */
  setOn(on: boolean) {
    if (on === this.store.getState().on) return;
    this.failed = false;
    this.store.setState({ on, problem: '' });
    if (!on) this.abort?.abort();
    this.schedule();
  }

  /** Another provider, model or key: what went wrong may not any more. */
  reset() {
    this.failed = false;
    this.store.setState({ problem: '' });
    this.schedule();
  }

  /** The author asks: now, whatever has changed, but within the limit. */
  async askNow() {
    const { on, asking, documentId } = this.store.getState();
    if (!on || asking || !documentId || !this.loaded) return;
    this.failed = false;
    this.clearTimer();
    await this.run(true);
  }

  private clearTimer() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
  }

  private schedule() {
    this.clearTimer();
    const { on, asking } = this.store.getState();
    if (!on || asking || this.failed || !this.visible || !this.loaded) return;
    const due = Math.max(
      this.lastEdit + PAUSE,
      (this.record?.at ?? -Infinity) + GAP
    );
    this.runIn(Math.max(0, due - this.deps.now()));
  }

  private runIn(ms: number, asked = false) {
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      void this.run(asked);
    }, ms);
  }

  private async run(asked: boolean) {
    const { documentId } = this.store.getState();
    const now = this.deps.look();
    if (!now) {
      if (asked)
        this.store.setState({ problem: 'Not ready yet. Try again shortly.' });
      return this.runIn(SOON, asked);
    }
    const { look, goal } = now;
    const seen = snapshot(look);
    const since = this.record && progress(this.record.seen, seen);
    if (!asked) {
      if (look.items.length <= SHOWN || (since && !isMeaningful(since))) return;
    }
    const problem = look.items.length
      ? this.deps.problem()
      : 'Nothing is waiting.';
    if (problem) {
      this.store.setState({ problem });
      return;
    }
    const sent = digest(look, since, goal);
    const most = mostTokens([CHECK_IN_SYSTEM, sent.text], this.deps.replyCap());
    const abort = new AbortController();
    this.abort = abort;
    this.store.setState({ asking: true, problem: '' });
    let taken: { month: string } | null = null;
    let advice: Advice | null = null;
    let error = '';
    try {
      const paid = this.deps.paid() ? await this.take(most) : null;
      if (typeof paid === 'string') {
        // Not a failure: a new month or a higher limit lets it go on.
        if (!this.left(abort))
          this.store.setState({ asking: false, problem: paid });
        return;
      }
      taken = paid;
      if (abort.signal.aborted) {
        // Left before anything was sent.
        if (taken) await this.giveBack(most, 0, taken.month);
      } else {
        const reply = await this.deps.ask(
          CHECK_IN_SYSTEM,
          sent.text,
          abort.signal
        );
        if (taken && reply.tokens !== null)
          await this.giveBack(most, reply.tokens, taken.month);
        advice = parseAdvice(reply.text, sent.keys);
        if (!advice) error = 'The model’s answer couldn’t be used.';
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (this.left(abort)) return;
    this.failed = !!error;
    if (advice) {
      this.record = { at: this.deps.now(), seen, advice };
      await this.deps.records
        .put(documentId!, this.record)
        .catch(() => undefined);
      if (this.left(abort)) return;
      this.store.setState({ advice, askedAt: this.record.at });
    }
    this.abort = null;
    this.store.setState({ asking: false, problem: error });
    this.schedule();
  }

  /** Another document, or switched off: what it said is not wanted. */
  private left(abort: AbortController): boolean {
    if (!abort.signal.aborted) return false;
    if (this.abort === abort) {
      this.abort = null;
      this.store.setState({ asking: false });
      // Switched on again meanwhile.
      this.schedule();
    }
    return true;
  }

  /** Take the most it could use from the limit, or say why not. */
  private take(most: number): Promise<{ month: string } | string> {
    return this.deps.lock(() => {
      const now = new Date(this.deps.now());
      const ledger = this.deps.readLedger();
      const after = reserve(ledger, most, now);
      if (!after)
        return `Not asked: it could go over your limit. ${budgetLine(ledger, now)}`;
      this.deps.writeLedger(after);
      return this.deps.readLedger().used === after.used
        ? { month: after.month }
        : 'Not asked: this browser doesn’t keep the count of tokens, so the limit can’t hold.';
    });
  }

  private giveBack(most: number, used: number, month: string) {
    return this.deps.lock(() =>
      this.deps.writeLedger(settle(this.deps.readLedger(), most, used, month))
    );
  }
}

/** The top of the list, in the order the last check-in gave. */
export const advised = (items: Look['items'], advice: Advice | null) =>
  topItems(items, advice?.order).map((i) => ({
    ...i,
    why: advice?.why[i.key] || i.why,
  }));
