/**
 * TinyASR's WebAssembly build (ADR 0085): its C interface
 * (include/tinyasr.h) as a session one can speak to. It runs in the
 * dictation worker, and in Node for `npm run test:dictation`.
 */
import type { ModelBytes } from './model.ts';
import type { SpeechEvent } from './transcript.ts';

interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(bytes: number): number;
  tinyasr_dealloc(at: number, bytes: number): void;
  tinyasr_clock(): number;
  // prettier-ignore
  tinyasr_load(asr: number, asrLength: number, vad: number, vadLength: number, error: number, errorLength: number): number;
  // prettier-ignore
  tinyasr_session_new(models: number, language: number, clock: number, beam: number, lowCpu: number, error: number, errorLength: number): number;
  // prettier-ignore
  tinyasr_session_set_context(session: number, title: number, description: number, caption: number, score: number): void;
  tinyasr_session_push(session: number, pcm: number, length: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
}

/** What the model hears: mono, this many samples a second. */
export const SAMPLE_RATE = 16_000;
/** Below 2 it takes no expected words. */
const BEAM = 4;
const ERROR_BYTES = 512;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const gunzip = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).arrayBuffer()
  );

export class SpeechEngine {
  private x: Exports;
  private models = 0;
  private session = 0;

  private constructor(x: Exports) {
    this.x = x;
  }

  static async load(files: ModelBytes): Promise<SpeechEngine> {
    const [{ instance }, model, pauses] = await Promise.all([
      WebAssembly.instantiate(files.engine, {
        env: { now: () => performance.now() / 1000 },
      }),
      gunzip(files.model),
      gunzip(files.pauses),
    ]);
    const x = instance.exports as unknown as Exports;
    const engine = new SpeechEngine(x);
    engine.models = engine.with([model, pauses], ([m, p]) =>
      engine.made((error) =>
        x.tinyasr_load(m, model.length, p, pauses.length, error, ERROR_BYTES)
      )
    );
    return engine;
  }

  /** Begin listening, leaning towards these words. */
  start(words: string[]): void {
    this.free();
    const { x } = this;
    this.session = this.with([encoder.encode('en\0')], ([language]) =>
      this.made((error) =>
        // prettier-ignore
        x.tinyasr_session_new(this.models, language, x.tinyasr_clock(), BEAM, 0, error, ERROR_BYTES)
      )
    );
    if (words.length)
      this.with([encoder.encode(`${words.join(', ')}\0`)], ([list]) =>
        x.tinyasr_session_set_context(this.session, list, 0, 0, 0)
      );
  }

  push(pcm: Float32Array): SpeechEvent[] {
    if (!this.session) return [];
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    return this.with([bytes], ([at]) =>
      this.events(this.x.tinyasr_session_push(this.session, at, pcm.length))
    );
  }

  finish(): SpeechEvent[] {
    if (!this.session) return [];
    const events = this.events(this.x.tinyasr_session_finish(this.session));
    this.free();
    return events;
  }

  private free() {
    if (this.session) this.x.tinyasr_session_free(this.session);
    this.session = 0;
  }

  private events = (at: number): SpeechEvent[] =>
    at ? JSON.parse(this.text(at)) : [];

  private text(at: number): string {
    // Read again each time: the memory moves when it grows.
    const memory = new Uint8Array(this.x.memory.buffer);
    return decoder.decode(memory.slice(at, memory.indexOf(0, at)));
  }

  /** Call `use` with copies of `parts` in the engine's memory. */
  private with<T>(parts: Uint8Array[], use: (at: number[]) => T): T {
    const places = parts.map((p) => this.x.tinyasr_alloc(p.length));
    const memory = new Uint8Array(this.x.memory.buffer);
    parts.forEach((p, i) => memory.set(p, places[i]));
    try {
      return use(places);
    } finally {
      parts.forEach((p, i) => this.x.tinyasr_dealloc(places[i], p.length));
    }
  }

  /** What `make` made, or its reason as an error. */
  private made(make: (error: number) => number): number {
    return this.with([new Uint8Array(ERROR_BYTES)], ([error]) => {
      const it = make(error);
      if (!it) throw new Error(this.text(error) || 'It gave no reason.');
      return it;
    });
  }
}
