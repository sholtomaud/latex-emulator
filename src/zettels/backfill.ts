/**
 * Zettels drafted for a whole library by a local model (ADR 0070 §6). It
 * says first what it would do, writes only to the inbox, takes one work at
 * a time with a pause between, and remembers the works it has done, so it
 * can be stopped and gone on with. Zotero, the model, storage and time are
 * passed in.
 */
import { Store } from '../core/store.ts';
import type { PluginResult } from '../references/zotero-plugin.ts';
import type {
  SourceMaterial,
  ZettelNode,
} from '../../zotero-plugin/src/protocol.ts';
import { DRAFT_SYSTEM, materialText, parseDrafts } from './drafting.ts';
import type { ZettelDraft } from './drafting.ts';
import { LLM_TAG } from './tags.ts';

/** The works done: each has its answer, even if that was "nothing". */
export interface DoneStore {
  all(): Promise<string[]>;
  add(key: string): Promise<void>;
}

export class MemoryDone implements DoneStore {
  private keys = new Set<string>();
  async all() {
    return [...this.keys];
  }
  async add(key: string) {
    this.keys.add(key);
  }
}

export interface BackfillDeps {
  zettels(): Promise<PluginResult>;
  library(): Promise<PluginResult>;
  material(key: string): Promise<PluginResult>;
  /** The local model's answer; throws with a reason for the author. */
  ask(system: string, content: string, signal: AbortSignal): Promise<string>;
  /** The plugin's zettel_create. */
  create(args: Record<string, unknown>): Promise<PluginResult>;
  done: DoneStore;
  /** Wait between works, or until told to stop. */
  pause(signal: AbortSignal): Promise<void>;
}

export interface Sample {
  work: string;
  drafts: ZettelDraft[];
  problem: string;
}

export interface BackfillState {
  phase: 'idle' | 'planning' | 'planned' | 'running' | 'stopped' | 'finished';
  /** Why it couldn't go on. */
  message: string;
  /** In the library. */
  works: number;
  /** Not drafted yet. */
  todo: number;
  /** Looked at in this run, and what came of them. */
  checked: number;
  made: number;
  /** Nothing to read: no abstract, marks or notes. */
  empty: number;
  failed: number;
  /** What a try gave; nothing of it was written. */
  samples: Sample[];
}

const TRY = 3;
/** Works looked at for a try, when most have nothing to read. */
const TRY_AMONG = 30;
const GIVE_UP = 3;

type Outcome =
  | { kind: 'drafts'; drafts: ZettelDraft[] }
  | { kind: 'empty' }
  | { kind: 'failed'; why: string };

/** Zotero refused or is gone: going on makes no sense. */
class ZoteroProblem extends Error {}

const ok = (r: PluginResult): unknown => {
  if (!r.ok) throw new ZoteroProblem(r.message);
  return r.result;
};

const NOTHING = { checked: 0, made: 0, empty: 0, failed: 0 };

export class Backfill {
  readonly store = new Store<BackfillState>({
    phase: 'idle',
    message: '',
    works: 0,
    todo: 0,
    ...NOTHING,
    samples: [],
  });
  private deps: BackfillDeps;
  private queue: { key: string; title: string }[] = [];
  private stopper = new AbortController();

  constructor(deps: BackfillDeps) {
    this.deps = deps;
  }

  /** What there is to do. The model isn't asked anything. */
  async plan(): Promise<void> {
    this.store.setState({ phase: 'planning', message: '', samples: [] });
    try {
      const { zettels } = ok(await this.deps.zettels()) as {
        zettels: ZettelNode[];
      };
      const { items } = ok(await this.deps.library()) as {
        items: { key: string; title: string }[];
      };
      const done = new Set([
        ...(await this.deps.done.all()),
        // Also in another browser: the drafts themselves say so.
        ...zettels
          .filter((z) => z.tags.includes(LLM_TAG))
          .flatMap((z) => z.sources.map((s) => s.key)),
      ]);
      this.queue = items.filter((i) => !done.has(i.key));
      this.store.setState({
        phase: 'planned',
        works: items.length,
        todo: this.queue.length,
        ...NOTHING,
      });
    } catch (e) {
      this.store.setState({ phase: 'idle', message: reason(e) });
    }
  }

  /** Draft for the first few works, to look at. Nothing is written. */
  async attempt(): Promise<void> {
    await this.working(async (signal) => {
      const samples: Sample[] = [];
      for (const { key, title } of this.queue.slice(0, TRY_AMONG)) {
        const o = await this.draft(key, signal);
        if (o.kind === 'empty') continue;
        samples.push({
          work: title,
          drafts: o.kind === 'drafts' ? o.drafts : [],
          problem: o.kind === 'failed' ? o.why : '',
        });
        this.store.setState({ samples: [...samples] });
        if (samples.length === TRY) break;
      }
      return 'planned';
    });
  }

  /** Draft for every work left, into the inbox. */
  async run(): Promise<void> {
    this.store.setState({ ...NOTHING, samples: [] });
    await this.working(async (signal) => {
      let inARow = 0;
      for (const { key } of this.queue) {
        const now = this.store.getState();
        const o = await this.draft(key, signal);
        const next = { checked: now.checked + 1 };
        if (o.kind === 'empty')
          this.store.setState({ ...next, empty: now.empty + 1 });
        else {
          if (o.kind === 'failed') {
            this.store.setState({ ...next, failed: now.failed + 1 });
            if (++inARow === GIVE_UP) throw new Error(o.why);
          } else {
            inARow = 0;
            for (const { title, body } of o.drafts)
              ok(
                await this.deps.create({
                  title,
                  body,
                  sources: [key],
                  tags: [LLM_TAG],
                })
              );
            await this.deps.done.add(key);
            this.queue = this.queue.filter((q) => q.key !== key);
            this.store.setState({
              ...next,
              made: now.made + o.drafts.length,
              todo: this.queue.length,
            });
          }
          await this.deps.pause(signal);
        }
        signal.throwIfAborted();
      }
      return 'finished';
    });
  }

  stop() {
    this.stopper.abort();
  }

  private async working(
    work: (signal: AbortSignal) => Promise<BackfillState['phase']>
  ) {
    this.stopper = new AbortController();
    const { signal } = this.stopper;
    this.store.setState({ phase: 'running', message: '' });
    try {
      this.store.setState({ phase: await work(signal) });
    } catch (e) {
      this.store.setState({
        phase: 'stopped',
        message: signal.aborted ? '' : reason(e),
      });
    }
  }

  private async draft(key: string, signal: AbortSignal): Promise<Outcome> {
    const material = materialText(
      ok(await this.deps.material(key)) as SourceMaterial
    );
    if (!material) return { kind: 'empty' };
    try {
      const reply = await this.deps.ask(DRAFT_SYSTEM, material, signal);
      const drafts = parseDrafts(reply, material);
      return drafts
        ? { kind: 'drafts', drafts }
        : { kind: 'failed', why: 'The model didn’t answer in the form asked.' };
    } catch (e) {
      signal.throwIfAborted();
      return { kind: 'failed', why: reason(e) };
    }
  }
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
