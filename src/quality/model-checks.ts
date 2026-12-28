/**
 * The model checks (ADR 0050): on request, each check sends its tasks to
 * the assistant's model, one at a time, in document order. What comes back
 * is verified before the author sees it: the quote must be in the text, and
 * an edit must leave what it may not change alone and bring no new finding
 * from the rules or the spelling. What fails goes back once, with the
 * reason. What holds becomes a suggested change, or a comment when the
 * author has to decide. A task is sent again only when its text changed.
 * Everything it touches is passed in, so this is tested in Node.
 */
import { Store } from '../core/store.ts';
import type { ChatMessage } from '../assistant/providers.ts';
import type { ReviewedStore } from '../assistant/review/review-controller.ts';
import {
  findParagraph,
  reviewKey,
  threadsIn,
} from '../assistant/review/paragraphs.ts';
import type { CommentsController } from '../comments/comments-controller.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { FlatEdit } from './repair.ts';
import {
  ANSWER_FORMAT,
  changesProtected,
  locate,
  parseFindings,
  retryMessage,
} from './model-findings.ts';
import type { ModelFinding } from './model-findings.ts';

export interface ModelTask {
  /** The part of the source it is about: quotes must be in it. */
  start: number;
  text: string;
  /** What the model gets. */
  message: string;
  /**
   * What the answer depends on; the same key isn't sent twice. Without one
   * it is `text`, and the text a suggestion leaves needs no second look.
   */
  key?: string;
}

export interface CheckInput {
  source: string;
  /** The rules' and the spelling's findings in it. */
  diagnostics: Diagnostic[];
}

/** One question worth asking a model. */
export interface ModelCheck {
  id: string;
  /** Begins its comments, as in “Clarity: …”. */
  name: string;
  /** Fixed text, so prompt caches keep it; ANSWER_FORMAT follows it. */
  instructions: string;
  tasks(input: CheckInput): ModelTask[];
  /** Its edits may change formulas and numbers (a notation check's do). */
  mayChangeProtected?: boolean;
}

export interface ModelChecksDeps {
  checks(): readonly ModelCheck[];
  document(): { id: string; source: string };
  /** The findings for this text, from the language worker. */
  diagnostics(source: string): Diagnostic[] | Promise<Diagnostic[]>;
  comments: CommentsController;
  /** Make an edit that waits for the author to accept it; false if it can't be. */
  suggest(edit: FlatEdit, note: string): boolean;
  /** The findings an edit would bring; null when they can't be computed. */
  tryEdits(source: string, edits: FlatEdit[]): Promise<Diagnostic[] | null>;
  /** The tasks already settled, per document, as hashes. */
  settled: ReviewedStore;
  /** Why the model can't be asked now, or null. */
  problem(): string | null;
  /** The model's answer; throws when it fails or is stopped. */
  ask(
    system: string,
    history: ChatMessage[],
    signal: AbortSignal
  ): Promise<string>;
}

export interface ModelChecksState {
  running: boolean;
  /** What is happening, or what the last run found ('' before any). */
  status: string;
}

/** Answers to one task: the first, and one after hearing what failed. */
const MAX_ANSWERS = 2;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export class ModelChecks {
  readonly store = new Store<ModelChecksState>({ running: false, status: '' });
  private deps: ModelChecksDeps;
  private abort: AbortController | null = null;
  private documentId: string | null = null;

  constructor(deps: ModelChecksDeps) {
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

  async run(): Promise<void> {
    if (this.abort) return;
    const problem = this.deps.problem();
    if (problem) return this.store.setState({ status: problem });
    const abort = new AbortController();
    this.abort = abort;
    const { id, source } = this.deps.document();
    this.documentId = id;
    const report = (state: Partial<ModelChecksState>) => {
      // A run whose document was closed says nothing.
      if (this.abort === abort) this.store.setState(state);
    };
    report({ running: true, status: 'Reading the document…' });
    let status: string;
    try {
      status = await this.check(id, source, abort.signal, (s) =>
        report({ status: s })
      );
    } catch (e) {
      status = `Stopped: ${e instanceof Error ? e.message : String(e)}`;
    }
    report({ running: false, status });
    if (this.abort === abort) this.abort = null;
  }

  private async check(
    id: string,
    source: string,
    signal: AbortSignal,
    say: (status: string) => void
  ): Promise<string> {
    const diagnostics = await this.deps.diagnostics(source);
    const all = this.deps
      .checks()
      .flatMap((check) =>
        check
          .tasks({ source, diagnostics })
          .map((task) => ({ check, task, key: task.key ?? task.text }))
      );
    if (!all.length) return 'There is nothing to check yet.';
    const hash = (check: ModelCheck, key: string) =>
      reviewKey(JSON.stringify([check.id, check.instructions, key]));
    const slot = `${id}#quality`;
    const before = new Set(await this.deps.settled.get(slot));
    const settled = new Set<string>();
    const seen = { suggested: 0, comments: 0, dropped: 0, same: 0 };
    let done = 0;
    let error = '';
    try {
      for (const { check, task, key } of all) {
        if (signal.aborted) break;
        const h = await hash(check, key);
        if (before.has(h) || settled.has(h)) {
          seen.same++;
          settled.add(h);
        } else {
          say(`${check.name}: ${done + 1} of ${all.length}…`);
          const text = await this.settle(id, check, task, signal, seen);
          if (signal.aborted) break;
          settled.add(h);
          if (task.key === undefined && text !== task.text)
            settled.add(await hash(check, text));
        }
        done++;
      }
    } catch (e) {
      if (!signal.aborted) error = e instanceof Error ? e.message : String(e);
    }
    // Stopped early: the tasks not reached keep their last result.
    const finished = done === all.length;
    await this.deps.settled.put(slot, [
      ...(finished ? settled : new Set([...before, ...settled])),
    ]);
    const extra = [
      seen.dropped && `${count(seen.dropped, 'finding')} failed the checks`,
      seen.same && `${seen.same} unchanged since the last check`,
    ].filter(Boolean);
    const stopped = error ? `: ${error.replace(/\.$/, '')}` : '';
    return [
      finished
        ? `Checked ${count(all.length, 'passage')}:`
        : `Stopped after ${done} of ${all.length}${stopped}.`,
      `${count(seen.suggested, 'suggested change')}, ${count(seen.comments, 'comment')}.`,
      extra.length ? `${extra.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** One task, asked until its findings hold or the answers run out. */
  private async settle(
    id: string,
    check: ModelCheck,
    task: ModelTask,
    signal: AbortSignal,
    seen: { suggested: number; comments: number; dropped: number }
  ): Promise<string> {
    const system = `${check.instructions}\n\n${ANSWER_FORMAT}`;
    const history: ChatMessage[] = [{ role: 'user', content: task.message }];
    const raised: string[] = [];
    let text = task.text;
    for (let answer = 1; ; answer++) {
      const reply = await this.deps.ask(system, history, signal);
      if (signal.aborted) return text;
      const findings = parseFindings(reply);
      const failed: { quote: string; why: string }[] = [];
      for (const f of findings ?? []) {
        const result = await this.raise(id, check, { ...task, text }, f);
        if (signal.aborted) return text;
        if ('why' in result) failed.push({ quote: f.quote, why: result.why });
        else if ('text' in result) {
          seen.suggested++;
          text = result.text;
        } else {
          if (result.added) seen.comments++;
          raised.push(f.quote);
        }
      }
      if (findings && !failed.length) break;
      if (answer === MAX_ANSWERS) {
        seen.dropped += failed.length;
        // Not JSON, twice: this model can't do it.
        if (!findings) throw new Error('the model didn’t answer as asked');
        break;
      }
      history.push(
        { role: 'assistant', content: reply },
        { role: 'user', content: retryMessage(failed) }
      );
    }
    await this.putRight(id, check, { ...task, text }, raised);
    return text;
  }

  /** Where the task's text is now; null when it changed or was closed. */
  private find(id: string, task: ModelTask) {
    const now = this.deps.document();
    if (now.id !== id || this.deps.comments.store.getState().documentId !== id)
      return null;
    const at = findParagraph(now.source, task.text, task.start);
    return at && { ...at, source: now.source };
  }

  /** Verify one finding and show it to the author. */
  private async raise(
    id: string,
    check: ModelCheck,
    task: ModelTask,
    f: ModelFinding
  ): Promise<{ why: string } | { text: string } | { added: boolean }> {
    const offset = locate(task.text, f.quote);
    if (typeof offset === 'string') return { why: offset };
    const at = this.find(id, task);
    // The author changed it meanwhile: the next run looks at it again.
    if (!at) return { added: false };
    const start = at.start + offset;
    const range = { start, end: start + f.quote.length };
    if (f.replacement !== undefined) {
      const { replacement } = f;
      if (!check.mayChangeProtected) {
        const why = changesProtected(f.quote, replacement);
        if (why) return { why };
      }
      const edit = { ...range, text: replacement };
      const worse = await this.deps.tryEdits(at.source, [edit]);
      if (worse?.length)
        return {
          why: `the replacement causes a new problem (${worse[0].message.replace(/\.$/, '')})`,
        };
      // Without the rules to confirm an edit, it stays a comment.
      if (
        worse &&
        this.find(id, task)?.start === at.start &&
        this.deps.suggest(edit, `${check.name}: ${f.problem}`)
      )
        return {
          text:
            task.text.slice(0, offset) +
            replacement +
            task.text.slice(offset + f.quote.length),
        };
    }
    // Already said there, and still so.
    if (threadsIn(this.ours(check), range).length) return { added: false };
    const suggestion = f.replacement ? `\n\nPerhaps: ${f.replacement}` : '';
    await this.deps.comments.add(
      { ...range, quote: f.quote },
      `${check.name}: ${f.problem}${suggestion}`,
      'assistant'
    );
    return { added: true };
  }

  private ours(check: ModelCheck) {
    return this.deps.comments.store
      .getState()
      .threads.filter(
        (t) =>
          t.openedBy === 'assistant' &&
          t.status === 'open' &&
          t.messages[0].text.startsWith(`${check.name}: `)
      );
  }

  /** Resolve this check's threads on the task that it no longer raises. */
  private async putRight(
    id: string,
    check: ModelCheck,
    task: ModelTask,
    raised: string[]
  ) {
    const at = this.find(id, task);
    if (!at) return;
    const still = raised.flatMap((quote) => {
      const offset = task.text.indexOf(quote);
      const start = at.start + offset;
      return offset < 0 ? [] : [{ start, end: start + quote.length }];
    });
    for (const t of threadsIn(this.ours(check), at))
      if (!still.some((r) => threadsIn([t], r).length))
        await this.deps.comments.resolve(t.id, true, 'assistant');
  }
}
