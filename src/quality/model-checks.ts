/**
 * The model checks (ADR 0050): on request, each check sends its tasks to
 * the assistant's model, one at a time, in document order. What comes back
 * is verified before the author sees it: the quote must be in the text, and
 * an edit must leave what it may not change alone and bring no new finding
 * from the rules or the spelling. What fails goes back once, with the
 * reason. What holds becomes a suggested change, or a comment when the
 * author has to decide. A task is sent again only when its text changed.
 * A check may also keep what it read in each task (ADR 0063): the author
 * sees it, and a later check can build on it.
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
import { parse } from '../latex/parser/parser.ts';
import { documentSections } from '../latex/sections.ts';
import type { FlatEdit } from './repair.ts';
import {
  answerFormat,
  asWritten,
  changesProtected,
  locate,
  parseAnswer,
  parseFindings,
  retryMessage,
} from './model-findings.ts';
import type { ModelFinding, ReadingFormat } from './model-findings.ts';
import { bodyRange } from './parts.ts';
import type { Reading, ReadingStore } from './readings.ts';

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
  /**
   * It is about the whole body, whatever `text` is: a quote is looked for
   * in the text as it is then, and the first place counts.
   */
  whole?: boolean;
}

export interface CheckInput {
  source: string;
  /** The rules' and the spelling's findings in it. */
  diagnostics: Diagnostic[];
  /** What the checks before it read. */
  readings?: readonly Reading[];
}

/** One question worth asking a model. */
export interface ModelCheck {
  id: string;
  /** Begins its comments, as in “Clarity: …”. */
  name: string;
  /** Said to the author when choosing what to check. */
  about?: string;
  /** The check it finishes, by id: it is switched on and off with that one. */
  partOf?: string;
  /** Fixed text, so prompt caches keep it; the answer's format follows it. */
  instructions: string;
  tasks(input: CheckInput): ModelTask[];
  /** Its edits may change formulas and numbers (a notation check's do). */
  mayChangeProtected?: boolean;
  /** More than MAX_FINDINGS, for a check whose tasks are long. */
  maxFindings?: number;
  /** What it keeps of each task besides the findings. */
  reading?: ReadingFormat & {
    /** The value to keep, made safe; null when it isn't what was asked. */
    parse(value: unknown, task: ModelTask): unknown;
    /** The value after an edit it suggested itself. */
    edited?(value: unknown, quote: string, replacement: string): unknown;
  };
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
  /** What the checks read, per document. */
  readings: ReadingStore;
  /** Checks the author switched off, by id. */
  skipped(): ReadonlySet<string>;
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
  /** What the checks read in this document, when last asked. */
  readings: readonly Reading[];
}

/** One run's findings, counted. */
interface Seen {
  suggested: number;
  comments: number;
  dropped: number;
}

/** Answers to one task: the first, and one after hearing what failed. */
const MAX_ANSWERS = 2;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What to run, when not everything the author left switched on. */
export interface RunOptions {
  /** The checks' ids; the ones that finish them come along. */
  only?: ReadonlySet<string>;
  /** Only passages in these of the document's sections, by index. */
  sections?: readonly number[] | null;
}

export class ModelChecks {
  readonly store = new Store<ModelChecksState>({
    running: false,
    status: '',
    readings: [],
  });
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
    this.store.setState({ running: false, status: '', readings: [] });
    void this.deps.readings.get(id).then(
      (readings) => {
        // A run that has started since brings its own.
        if (this.documentId === id && !this.abort)
          this.store.setState({ readings: readings ?? [] });
      },
      () => {} // Asked again when checked again.
    );
  }

  stop() {
    this.abort?.abort();
  }

  /** Returns what it reports at the end. */
  async run(options: RunOptions = {}): Promise<string> {
    if (this.abort) return 'Another check is running.';
    const problem = this.deps.problem();
    if (problem) {
      this.store.setState({ status: problem });
      return problem;
    }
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
      status = await this.check(id, source, options, abort.signal, (s) =>
        report({ status: s })
      );
    } catch (e) {
      status = `Stopped: ${e instanceof Error ? e.message : String(e)}`;
    }
    report({ running: false, status });
    if (this.abort === abort) this.abort = null;
    return status;
  }

  private async check(
    id: string,
    source: string,
    { only, sections }: RunOptions,
    signal: AbortSignal,
    say: (status: string) => void
  ): Promise<string> {
    const checks = this.deps.checks();
    const skipped = this.deps.skipped();
    const off = (check: ModelCheck) =>
      only ? !only.has(check.partOf ?? check.id) : skipped.has(check.id);
    const slot = `${id}#quality`;
    const before = new Set(await this.deps.settled.get(slot));
    const old = new Map(
      ((await this.deps.readings.get(id)) ?? []).map((r) => [r.hash, r])
    );
    const settled = new Set<string>();
    /** In the order of the checks, then of the document. */
    const readings = new Map<string, Reading>();
    const seen = { suggested: 0, comments: 0, dropped: 0, same: 0 };
    const hash = (check: ModelCheck, key: string) =>
      reviewKey(JSON.stringify([check.id, check.instructions, key]));
    // The text as it is when a check starts: the one before may have edited it.
    let read = { source, diagnostics: await this.deps.diagnostics(source) };
    const tasksOf = async (check: ModelCheck) => {
      const now = this.deps.document();
      if (now.id === id && now.source !== read.source)
        read = {
          source: now.source,
          diagnostics: await this.deps.diagnostics(now.source),
        };
      return check.tasks({ ...read, readings: [...readings.values()] });
    };
    /** Whether a task is asked for; the others keep what is known of them. */
    const wanted = (check: ModelCheck) => {
      if (off(check)) return () => false;
      if (!sections) return () => true;
      const all = documentSections(parse(read.source).root, read.source);
      const inside = sections.flatMap((i) => (all[i] ? [all[i].range] : []));
      return (t: ModelTask) =>
        !t.whole && inside.some((r) => t.start >= r.start && t.start < r.end);
    };
    const sizes = checks.map(
      (check) =>
        check
          .tasks({ ...read, readings: [...old.values()] })
          .filter(wanted(check)).length
    );
    const total = () => sizes.reduce((sum, n) => sum + n, 0);
    let done = 0;
    let error = '';
    try {
      for (const [i, check] of checks.entries()) {
        if (signal.aborted) break;
        const tasks = await tasksOf(check);
        const isWanted = wanted(check);
        sizes[i] = tasks.filter(isWanted).length;
        for (const task of tasks) {
          if (signal.aborted) break;
          const h = await hash(check, task.key ?? task.text);
          const known = old.get(h);
          const asked = isWanted(task);
          if (
            settled.has(h) ||
            (before.has(h) && (!check.reading || known)) ||
            !asked
          ) {
            if (asked) {
              seen.same++;
              done++;
            }
            if (before.has(h)) settled.add(h);
            if (known) readings.set(h, known);
            continue;
          }
          say(`${check.name}: ${done + 1} of ${total()}…`);
          const { text, value } = await this.settle(
            id,
            check,
            task,
            signal,
            seen
          );
          if (signal.aborted) break;
          const hashes = [h];
          if (task.key === undefined && text !== task.text)
            hashes.push(await hash(check, text));
          for (const x of hashes) settled.add(x);
          const last = hashes.at(-1)!;
          if (check.reading)
            readings.set(last, { check: check.id, hash: last, value });
          done++;
        }
      }
    } catch (e) {
      if (!signal.aborted) error = e instanceof Error ? e.message : String(e);
    }
    // Stopped early: the tasks not reached keep their last result.
    const finished = !signal.aborted && !error;
    if (!finished)
      for (const [h, r] of old) if (!readings.has(h)) readings.set(h, r);
    const kept = [...readings.values()];
    await this.deps.settled.put(slot, [
      ...(finished ? settled : new Set([...before, ...settled])),
    ]);
    await this.deps.readings.put(id, kept);
    if (this.documentId === id) this.store.setState({ readings: kept });
    if (finished && !total()) return 'There is nothing to check yet.';
    const extra = [
      seen.dropped && `${count(seen.dropped, 'finding')} failed the checks`,
      seen.same && `${seen.same} unchanged since the last check`,
    ].filter(Boolean);
    const stopped = error ? `: ${error.replace(/\.$/, '')}` : '';
    return [
      finished
        ? `Checked ${count(total(), 'passage')}:`
        : `Stopped after ${done} of ${total()}${stopped}.`,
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
    seen: Seen
  ): Promise<{ text: string; value: unknown }> {
    const { reading } = check;
    const system = `${check.instructions}\n\n${answerFormat(reading, check.maxFindings)}`;
    const history: ChatMessage[] = [{ role: 'user', content: task.message }];
    const raised: string[] = [];
    let text = task.text;
    /** From the first answer that has it; a corrected one may leave it out. */
    let value: unknown = null;
    for (let answer = 1; ; answer++) {
      const reply = await this.deps.ask(system, history, signal);
      if (signal.aborted) return { text, value };
      if (reading)
        value ??= reading.parse(parseAnswer(reply)?.[reading.field], {
          ...task,
          text,
        });
      const findings =
        reading && value === null
          ? null
          : parseFindings(reply, check.maxFindings);
      const failed: { quote: string; why: string }[] = [];
      for (const f of findings ?? []) {
        const result = await this.raise(id, check, { ...task, text }, f);
        if (signal.aborted) return { text, value };
        if ('why' in result) failed.push({ quote: f.quote, why: result.why });
        else if ('text' in result) {
          seen.suggested++;
          text = result.text;
          value =
            reading?.edited?.(value, result.quote, f.replacement!) ?? value;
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
    return { text, value };
  }

  /** Where the task's text is now; null when it changed or was closed. */
  private find(id: string, task: ModelTask) {
    const now = this.deps.document();
    if (now.id !== id || this.deps.comments.store.getState().documentId !== id)
      return null;
    const at = findParagraph(now.source, task.text, task.start);
    return at && { ...at, source: now.source };
  }

  /** A task on the whole body, as the body is now. */
  private current(id: string, task: ModelTask): ModelTask {
    const now = this.deps.document();
    if (!task.whole || now.id !== id) return task;
    const { start, end } = bodyRange(now.source);
    return { ...task, start, text: now.source.slice(start, end) };
  }

  /** Verify one finding and show it to the author. */
  private async raise(
    id: string,
    check: ModelCheck,
    asked: ModelTask,
    f: ModelFinding
  ): Promise<
    { why: string } | { text: string; quote: string } | { added: boolean }
  > {
    const task = this.current(id, asked);
    const quote = asWritten(task.text, f.quote);
    const offset = locate(task.text, quote, task.whole);
    if (typeof offset === 'string') return { why: offset };
    const at = this.find(id, task);
    // The author changed it meanwhile: the next run looks at it again.
    if (!at) return { added: false };
    const start = at.start + offset;
    const range = { start, end: start + quote.length };
    if (f.replacement !== undefined && !task.whole) {
      const { replacement } = f;
      if (!check.mayChangeProtected) {
        const why = changesProtected(quote, replacement);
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
          quote,
          text:
            task.text.slice(0, offset) +
            replacement +
            task.text.slice(offset + quote.length),
        };
    }
    // Already said there, and still so.
    if (threadsIn(this.ours(check), range).length) return { added: false };
    const suggestion = f.replacement ? `\n\nPerhaps: ${f.replacement}` : '';
    await this.deps.comments.add(
      { ...range, quote },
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
    asked: ModelTask,
    raised: string[]
  ) {
    const task = this.current(id, asked);
    const at = this.find(id, task);
    if (!at) return;
    const still = raised.flatMap((q) => {
      const quote = asWritten(task.text, q);
      const offset = task.text.indexOf(quote);
      const start = at.start + offset;
      return offset < 0 ? [] : [{ start, end: start + quote.length }];
    });
    for (const t of threadsIn(this.ours(check), at))
      if (!still.some((r) => threadsIn([t], r).length))
        await this.deps.comments.resolve(t.id, true, 'assistant');
  }
}
