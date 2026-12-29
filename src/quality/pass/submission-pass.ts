/**
 * The submission pass (#111, ADR 0064): one instruction, read into a plan,
 * then each area checked in turn. Its lines are the summary card. The
 * checks themselves, the model and the document are passed in, so this is
 * tested in Node.
 */
import { Store } from '../../core/store.ts';
import type { Range } from '../../latex/source.ts';
import { AREAS, AREA_IDS, EVERYTHING, describePlan } from './plan.ts';
import type { AreaId, PassPlan } from './plan.ts';

/** Something found that is neither a tracked change nor a comment. */
export interface PassItem {
  text: string;
  /** Where in the source, as it was then. */
  range?: Range;
  /** Its words then, to find it again. */
  quote?: string;
  /** What the author can do about it; true once it is done. */
  action?: { label: string; run(): boolean | Promise<boolean> };
}

export interface AreaResult {
  summary: string;
  items?: PassItem[];
  /** It couldn't run: the summary says why. */
  skipped?: boolean;
}

export interface PassLine extends AreaResult {
  area: AreaId;
  state: 'waiting' | 'running' | 'done' | 'skipped' | 'stopped';
}

export interface PassState {
  running: boolean;
  /** What the instruction was taken to mean ('' before any). */
  understood: string;
  lines: PassLine[];
}

export interface PassDeps {
  documentId(): string;
  /** The sections as the author calls them. */
  sections(): string[];
  /** Why the model can't be asked, or null. */
  problem(): string | null;
  plan(
    instruction: string,
    names: string[],
    signal: AbortSignal
  ): Promise<PassPlan>;
  /** Check one area; stops when the signal aborts. */
  check(area: AreaId, plan: PassPlan, signal: AbortSignal): Promise<AreaResult>;
}

/**
 * The order they run in: keys are put right before the wording is read,
 * and the page is measured last, with every edit in it.
 */
const ORDER: AreaId[] = [
  'references',
  'grammar',
  'notation',
  'argument',
  'originality',
  'formatting',
];

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class SubmissionPass {
  readonly store = new Store<PassState>({
    running: false,
    understood: '',
    lines: [],
  });
  private deps: PassDeps;
  private abort: AbortController | null = null;
  private documentId: string | null = null;

  constructor(deps: PassDeps) {
    this.deps = deps;
  }

  /** Another document is open: the card is the last one's. */
  documentChanged(id: string) {
    if (id === this.documentId) return;
    this.documentId = id;
    this.abort?.abort();
    this.abort = null;
    this.store.setState({ running: false, understood: '', lines: [] });
  }

  stop() {
    this.abort?.abort();
  }

  async run(instruction: string): Promise<void> {
    if (this.abort) return;
    const abort = new AbortController();
    this.abort = abort;
    this.documentId = this.deps.documentId();
    const { signal } = abort;
    const report = (state: Partial<PassState>) => {
      // A run whose document was closed says nothing.
      if (this.abort === abort) this.store.setState(state);
    };
    const names = this.deps.sections();
    report({
      running: true,
      understood: 'Reading the instruction…',
      lines: [],
    });
    let plan = EVERYTHING;
    let note = '';
    // Without a model, every area still says what it can or why it can't.
    if (instruction.trim() && !this.deps.problem())
      try {
        plan = await this.deps.plan(instruction, names, signal);
      } catch (e) {
        note = ` The model couldn’t read the instruction: ${message(e)}`;
      }
    else if (instruction.trim())
      note = ' Without the assistant’s model the instruction can’t be read.';
    if (!signal.aborted) {
      const lines = AREA_IDS.filter((id) => plan.areas.includes(id)).map(
        (area): PassLine => ({ area, state: 'waiting', summary: '' })
      );
      const set = (area: AreaId, line: Partial<PassLine>) => {
        const at = lines.findIndex((l) => l.area === area);
        lines[at] = { ...lines[at], ...line };
        report({ lines: [...lines] });
      };
      report({ understood: `${describePlan(plan, names)}${note}`, lines });
      for (const area of ORDER.filter((id) => plan.areas.includes(id))) {
        if (signal.aborted) {
          set(area, { state: 'stopped', summary: 'Not checked.' });
          continue;
        }
        set(area, { state: 'running', summary: 'Checking…' });
        try {
          const result = await this.deps.check(area, plan, signal);
          set(area, {
            ...result,
            state: signal.aborted
              ? 'stopped'
              : result.skipped
                ? 'skipped'
                : 'done',
          });
        } catch (e) {
          set(area, {
            state: 'stopped',
            summary: `Stopped: ${message(e).replace(/\.$/, '')}.`,
          });
        }
      }
    } else report({ understood: 'Stopped.' });
    report({ running: false });
    if (this.abort === abort) this.abort = null;
  }

  /** The author did what an item offers: it is no longer to do. */
  settled(area: AreaId, item: PassItem) {
    this.store.setState({
      lines: this.store
        .getState()
        .lines.map((l) =>
          l.area === area
            ? { ...l, items: l.items?.filter((i) => i !== item) }
            : l
        ),
    });
  }
}

/** Whether a change's note or a comment comes from this area's checks. */
export const isOf = (area: AreaId, text: string | undefined): boolean =>
  !!text &&
  AREAS[area].notes.some((n) => new RegExp(`^${n}\\b[^:]*: `).test(text));

/** What is left to do, for the card's last line. */
export function leftToDo(
  lines: readonly PassLine[],
  changes: number,
  comments: number
): string {
  const items = lines.reduce((n, l) => n + (l.items?.length ?? 0), 0);
  const missed = lines.filter(
    (l) => l.state === 'skipped' || l.state === 'stopped'
  ).length;
  const count = (n: number, one: string, many = `${one}s`) =>
    n ? [`${n} ${n === 1 ? one : many}`] : [];
  const left = [
    ...count(
      changes,
      'change to accept or reject',
      'changes to accept or reject'
    ),
    ...count(comments, 'comment to answer', 'comments to answer'),
    ...count(items, 'other thing to look at', 'other things to look at'),
  ].join(', ');
  const unchecked = missed
    ? ` ${missed} ${missed === 1 ? 'area wasn’t' : 'areas weren’t'} checked.`
    : '';
  return `${left ? `Left to do: ${left}.` : 'Nothing found that is left to do. Read it once more yourself before you submit.'}${unchecked}`;
}

/** The lines around a range, as the chat takes a selection. */
export function linesAt(source: string, { start, end }: Range) {
  const from = source.lastIndexOf('\n', start - 1) + 1;
  const next = source.indexOf('\n', end);
  const to = next < 0 ? source.length : next;
  const line = (at: number) => source.slice(0, at).split('\n').length;
  return {
    text: source.slice(from, to),
    startLine: line(from),
    endLine: line(to),
  };
}
