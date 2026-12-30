/**
 * What the app and an extension's frame say to each other (ADR 0069), over
 * a MessagePort only the two of them hold. Nothing that arrives is trusted
 * to have the right shape. Pure: the port is passed in.
 */
import type { CommandResult } from '../commands/command.ts';

/** The open document, as an extension with permission sees it. */
export interface ExtensionDocument {
  name: string;
  source: string;
}

export type Kind = 'checker' | 'command' | 'tool';

/** What an extension's code registered. */
export type Registered = Record<Kind, string[]>;

export interface PortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  close(): void;
}

export interface ConnectionDeps {
  /** One of the app's commands, for the extension's code. */
  call(name: string, args: unknown): Promise<CommandResult>;
  /** It can't go on: its code failed, or it stopped answering. */
  problem(message: string): void;
  /** How long its code has to load and register. */
  startMs?: number;
}

const names = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 100) : [];
const words = (v: unknown) =>
  (typeof v === 'string' && v ? v : 'It gave no reason.').slice(0, 500);

/** Calls to the app that may be waiting at once. */
const MAX_CALLS = 20;

export class ExtensionConnection {
  /** Settled once its code has run; rejects when that failed. */
  readonly ready: Promise<Registered>;
  private port: PortLike;
  private deps: ConnectionDeps;
  private waiting = new Map<
    number,
    { resolve(v: unknown): void; reject(e: Error): void }
  >();
  private next = 0;
  private calls = 0;
  private closed = false;
  private started: {
    resolve(r: Registered): void;
    reject(e: Error): void;
  } | null = null;

  constructor(port: PortLike, deps: ConnectionDeps) {
    this.port = port;
    this.deps = deps;
    this.ready = new Promise((resolve, reject) => {
      this.started = { resolve, reject };
    });
    // Whoever only listens for problems needn't handle this too.
    this.ready.catch(() => {});
    const timer = setTimeout(
      () => this.fail('It took too long to start.'),
      deps.startMs ?? 10_000
    );
    const done = () => clearTimeout(timer);
    this.ready.then(done, done);
    port.onmessage = (e) => this.receive(e.data);
  }

  /** Run something it registered. A late answer is a problem. */
  run(kind: Kind, name: string, input: unknown, ms: number): Promise<unknown> {
    if (this.closed)
      return Promise.reject(new Error('The extension has stopped.'));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.fail(`It didn’t answer within ${Math.round(ms / 1000)} s.`),
        ms
      );
      const settle =
        <T>(f: (v: T) => void) =>
        (v: T) => {
          clearTimeout(timer);
          this.waiting.delete(id);
          f(v);
        };
      this.waiting.set(id, {
        resolve: settle(resolve),
        reject: settle(reject),
      });
      this.port.postMessage({ type: 'run', id, kind, name, input });
    });
  }

  /** The document changed (null: it may no longer be read). */
  document(document: ExtensionDocument | null): void {
    if (!this.closed) this.port.postMessage({ type: 'document', document });
  }

  /** Stop for good: whatever was waiting fails. */
  close(why = 'The extension has stopped.'): void {
    if (this.closed) return;
    this.closed = true;
    this.port.onmessage = null;
    this.port.close();
    this.started?.reject(new Error(why));
    for (const { reject } of this.waiting.values()) reject(new Error(why));
  }

  /** Stop, and say why. */
  fail(message: string): void {
    if (this.closed) return;
    this.close(message);
    this.deps.problem(message);
  }

  private receive(data: unknown) {
    if (typeof data !== 'object' || data === null) return;
    const m = data as Record<string, unknown>;
    switch (m.type) {
      case 'ready':
        this.started?.resolve({
          checker: names(m.checkers),
          command: names(m.commands),
          tool: names(m.tools),
        });
        break;
      case 'error':
        this.fail(words(m.message));
        break;
      case 'result': {
        const asked = this.waiting.get(m.id as number);
        if (m.ok === true) asked?.resolve(m.value);
        else asked?.reject(new Error(words(m.message)));
        break;
      }
      case 'call':
        if (typeof m.name === 'string') void this.answer(m.id, m.name, m.args);
    }
  }

  private async answer(id: unknown, name: string, args: unknown) {
    let result: CommandResult;
    if (this.calls >= MAX_CALLS)
      result = {
        ok: false,
        code: 'unavailable',
        message: `Wait for earlier calls first: at most ${MAX_CALLS} at once.`,
      };
    else {
      this.calls++;
      try {
        result = await this.deps.call(name, args ?? {});
      } finally {
        this.calls--;
      }
    }
    if (!this.closed) this.port.postMessage({ type: 'answer', id, ...result });
  }
}
