/**
 * AI inline suggestions as the author types (ADR 0036): a pause asks the
 * model for the next words; typing along with the answer keeps it, with no
 * new request; a failure pauses it until reset. The model and the clock are
 * passed in, so this is tested in Node; inline-service.ts wires it up.
 */
import { Store } from '../../core/store.ts';
import { cleanSuggestion, inlineContextAt } from './inline-context.ts';
import type { InlineContext } from './inline-context.ts';
import type { TextEdit } from '../../changes/changes.ts';

export interface InlineDeps {
  /** The model's reply; throws with a readable message. */
  ask(context: InlineContext, signal: AbortSignal): Promise<string>;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** How long a pause in typing is, in ms. */
  pause?: number;
}

export interface InlineState {
  on: boolean;
  /** Why it paused ('' when it didn't). */
  error: string;
}

const PAUSE = 500;

/** The pane's status line. */
export const inlineStatus = ({ on, error }: InlineState): string =>
  on && error ? `Suggestions paused: ${error}` : '';

export class InlineSuggester {
  readonly store = new Store<InlineState>({ on: false, error: '' });
  private deps: InlineDeps;
  /** The last suggestion, and the text it continues. */
  private last: { before: string; after: string; text: string } | null = null;

  constructor(deps: InlineDeps) {
    this.deps = deps;
  }

  setOn(on: boolean) {
    if (on === this.store.getState().on) return;
    this.last = null;
    this.store.setState({ on, error: '' });
  }

  /** Something changed (the model, a key, the document): try again. */
  reset() {
    this.last = null;
    if (this.store.getState().error) this.store.setState({ error: '' });
  }

  /** The author dismissed the suggestion: don't bring it back. */
  dismiss() {
    this.last = null;
  }

  /**
   * This edit to `source` accepts the suggestion, or its next words. The
   * author typing the same letters does not: those come one at a time.
   */
  accepts({ start, end, text }: TextEdit, source: string): boolean {
    const { last } = this;
    if (!last || start !== end || text.length < 2) return false;
    const before = source.slice(0, start);
    return (
      source.slice(start) === last.after &&
      before.startsWith(last.before) &&
      (last.before + last.text).startsWith(before + text)
    );
  }

  /** What to show after the cursor, or null. */
  async suggest(
    text: string,
    offset: number,
    signal: AbortSignal
  ): Promise<string | null> {
    const { on, error } = this.store.getState();
    if (!on || error || signal.aborted) return null;
    const before = text.slice(0, offset);
    const after = text.slice(offset);
    const { last } = this;
    if (last && last.after === after && before.startsWith(last.before)) {
      const typed = before.slice(last.before.length);
      // Typed to its end, or accepted: wait for the author to go on.
      if (last.text.startsWith(typed))
        return last.text.slice(typed.length) || null;
    }
    const context = inlineContextAt(text, offset);
    if (!context || !(await this.pause(signal))) return null;
    try {
      const reply = await this.deps.ask(context, signal);
      if (signal.aborted) return null;
      const suggestion = cleanSuggestion(reply, context);
      this.last = suggestion ? { before, after, text: suggestion } : null;
      return suggestion;
    } catch (e) {
      if (!signal.aborted)
        this.store.setState({
          error: e instanceof Error ? e.message : String(e),
        });
      return null;
    }
  }

  /** Wait for a pause in typing: false if a key was typed first. */
  private pause(signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const stop = () => {
        this.deps.clearTimer(timer);
        resolve(false);
      };
      const timer = this.deps.setTimer(() => {
        signal.removeEventListener('abort', stop);
        resolve(true);
      }, this.deps.pause ?? PAUSE);
      signal.addEventListener('abort', stop, { once: true });
    });
  }
}
