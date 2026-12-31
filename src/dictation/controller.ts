/**
 * Dictation (#242, ADR 0085): from downloading the speech model once, to
 * listening, to final text in the document. The model's files, the engine,
 * the microphone and the editor are passed in, so this is tested in Node;
 * dictation-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import { ModelError } from './model.ts';
import type { ModelBytes } from './model.ts';
import { heard } from './transcript.ts';
import type { SpeechEvent } from './transcript.ts';

export type Phase =
  /** The extension is off. */
  | 'off'
  /** The model isn't here. */
  | 'missing'
  | 'downloading'
  | 'ready'
  | 'starting'
  | 'listening'
  /** Hearing the last of what was said. */
  | 'finishing';

export interface DictationState {
  phase: Phase;
  /** Bytes of the model, while it downloads. */
  done: number;
  total: number;
  /** Heard, but not final yet. */
  partial: string;
  /** What went wrong last; '' when nothing did. */
  problem: string;
}

export interface Microphone {
  close(): void;
}

export interface Engine {
  start(words: string[]): void;
  push(pcm: Float32Array<ArrayBuffer>): void;
  /** Its last events come before 'stopped'. */
  stop(): void;
  close(): void;
}

export interface EngineEvents {
  heard(events: SpeechEvent[]): void;
  stopped(): void;
  failed(message: string): void;
}

export interface DictationDeps {
  saved(): Promise<ModelBytes | null>;
  download(
    progress: (done: number, total: number) => void,
    signal: AbortSignal
  ): Promise<void>;
  engine(files: ModelBytes, events: EngineEvents): Promise<Engine>;
  microphone(
    sound: (pcm: Float32Array<ArrayBuffer>) => void,
    ended: () => void
  ): Promise<Microphone>;
  /** Words the document makes likely. */
  words(): string[];
  /** Put final text in the document; false when it can't be edited. */
  insert(text: string, join: boolean): boolean;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class DictationController {
  readonly store = new Store<DictationState>({
    phase: 'off',
    done: 0,
    total: 0,
    partial: '',
    problem: '',
  });
  private deps: DictationDeps;
  private engine: Engine | null = null;
  private microphone: Microphone | null = null;
  private downloading: AbortController | null = null;
  /** Counts up when turned off, so that what was under way is dropped. */
  private life = 0;
  /** Asked to stop while still starting. */
  private stopAsked = false;

  constructor(deps: DictationDeps) {
    this.deps = deps;
  }

  private phase(): Phase {
    return this.store.getState().phase;
  }

  /**
   * The extension was turned on: `now` by the author, who then gets the
   * model, or on an earlier visit.
   */
  async turnOn(now: boolean): Promise<void> {
    if (this.phase() !== 'off') return;
    const life = ++this.life;
    this.store.setState({ phase: 'missing', problem: '' });
    const saved = await this.deps.saved().catch(() => null);
    if (life !== this.life || this.phase() !== 'missing') return;
    if (saved) this.store.setState({ phase: 'ready' });
    else if (now) await this.download();
  }

  turnOff(): void {
    this.life++;
    this.downloading?.abort();
    this.downloading = null;
    this.release();
    this.store.setState({ phase: 'off', partial: '', problem: '' });
  }

  async download(): Promise<void> {
    if (this.phase() !== 'missing') return;
    const { life } = this;
    const stop = (this.downloading = new AbortController());
    const mine = () => life === this.life && !stop.signal.aborted;
    this.store.setState({
      phase: 'downloading',
      done: 0,
      total: 0,
      problem: '',
    });
    try {
      await this.deps.download((done, total) => {
        if (mine()) this.store.setState({ done, total });
      }, stop.signal);
      if (mine()) this.store.setState({ phase: 'ready' });
    } catch (e) {
      if (mine()) this.store.setState({ phase: 'missing', problem: said(e) });
    }
  }

  cancelDownload(): void {
    if (this.phase() !== 'downloading') return;
    this.downloading?.abort();
    this.store.setState({ phase: 'missing' });
  }

  /** The microphone button: start, stop, or fetch the model first. */
  async toggle(): Promise<void> {
    switch (this.phase()) {
      case 'missing':
        return this.download();
      case 'ready':
        return this.start();
      case 'starting':
      case 'listening':
        this.stop();
    }
  }

  /** Stop listening; what was said until now still comes. */
  stop(): void {
    if (this.phase() === 'starting') this.stopAsked = true;
    if (this.phase() !== 'listening') return;
    this.microphone?.close();
    this.microphone = null;
    this.store.setState({ phase: 'finishing' });
    this.engine!.stop();
  }

  private async start(): Promise<void> {
    const { life } = this;
    this.stopAsked = false;
    this.store.setState({ phase: 'starting', partial: '', problem: '' });
    try {
      // The microphone first: the browser asks for it on the click.
      let engine: Engine | null = null;
      const early: Float32Array<ArrayBuffer>[] = [];
      const microphone = await this.deps.microphone(
        (pcm) => (engine ? engine.push(pcm) : early.push(pcm)),
        () => this.stop()
      );
      if (life !== this.life) return microphone.close();
      this.microphone = microphone;
      const running = this.engine ?? (await this.load(life));
      if (!running) return;
      running.start(this.deps.words());
      for (const pcm of early) running.push(pcm);
      engine = running;
      this.store.setState({ phase: 'listening' });
      if (this.stopAsked) this.stop();
    } catch (e) {
      if (life === this.life) this.fail(said(e));
    }
  }

  private async load(life: number): Promise<Engine | null> {
    const files = await this.deps.saved();
    if (life !== this.life) return null;
    if (!files) {
      this.release();
      this.store.setState({
        phase: 'missing',
        problem: 'The browser has cleared the speech model. Download it again.',
      });
      return null;
    }
    const engine = await this.deps
      .engine(files, {
        heard: (events) => life === this.life && this.heard(events),
        stopped: () => {
          if (life === this.life && this.phase() === 'finishing')
            this.store.setState({ phase: 'ready', partial: '' });
        },
        failed: (message) => {
          if (life === this.life) this.fail(broke(message));
        },
      })
      .catch((e) => {
        throw new ModelError(broke(said(e)));
      });
    if (life !== this.life) {
      engine.close();
      return null;
    }
    return (this.engine = engine);
  }

  private heard(events: SpeechEvent[]) {
    if (this.phase() !== 'listening' && this.phase() !== 'finishing') return;
    const { text, join, partial } = heard(events);
    if (partial !== null) this.store.setState({ partial });
    if (text && !this.deps.insert(text, join))
      this.fail(`The document can’t be edited now. Not written: “${text}”`);
  }

  private fail(problem: string) {
    this.release();
    this.store.setState({ phase: 'ready', partial: '', problem });
  }

  private release() {
    this.microphone?.close();
    this.microphone = null;
    this.engine?.close();
    this.engine = null;
  }
}

const broke = (message: string) => `The speech engine stopped: ${message}`;
