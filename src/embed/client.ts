/**
 * The host page's side of the protocol (frame-protocol.ts, ADR 0056): a
 * workbench in an iframe as an object with the workbench's own methods and
 * events. Its own small module (latex-emulator-client.js): a host that
 * uses the iframe needs none of the editor.
 */
import type { FailureCode } from '../commands/command.ts';
import type { LatexApp, LatexFrame } from './api.ts';
import { APP, WORKBENCH, greeting } from './frame-protocol.ts';
import type { Call, Greeting, Reply, Surface } from './frame-protocol.ts';
import { API_VERSION } from './version.ts';

const TIMEOUT_MS = 30_000;

const failure = (code: FailureCode, message: string) =>
  Object.assign(new Error(message), { name: 'LatexCommandError', code });

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

class Frame extends EventTarget {
  port: MessagePort | null = null;
  private waiting = new Map<number, Waiting>();
  private lastId = 0;

  constructor({ methods, properties }: Surface) {
    super();
    for (const method of [...(properties.length ? ['set'] : []), ...methods])
      Object.defineProperty(this, method, {
        value: (...args: unknown[]) => this.call(method, args),
      });
  }

  call(method: string, args: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.port)
        return reject(failure('unavailable', 'The connection is closed.'));
      const call: Call = { id: ++this.lastId, method, args };
      try {
        this.port.postMessage(call);
      } catch (e) {
        // A function, say, can't be sent to another page.
        return reject(failure('invalid-arguments', (e as Error).message));
      }
      this.waiting.set(call.id, { resolve, reject });
    });
  }

  hear(reply: Reply) {
    if ('event' in reply) {
      this.dispatchEvent(
        new CustomEvent(reply.event, { detail: reply.detail })
      );
      return;
    }
    if ('ready' in reply) return;
    const waiting = this.waiting.get(reply.id);
    this.waiting.delete(reply.id);
    if (reply.ok) waiting?.resolve(reply.value);
    else waiting?.reject(failure(reply.code, reply.message));
  }

  /** The port is gone, and so are the answers it owed. */
  drop(why: string) {
    this.port?.close();
    this.port = null;
    for (const w of this.waiting.values())
      w.reject(failure('unavailable', why));
    this.waiting.clear();
  }
}

const major = (version: unknown) => String(version).split('.')[0];

interface ConnectOptions {
  win?: Window;
  timeoutMs?: number;
}

export const connectFrame = (
  iframe: HTMLIFrameElement,
  origin: string,
  options?: ConnectOptions
) => connect<LatexFrame>(WORKBENCH, iframe, origin, options);

/** The whole app in an iframe, with the host keeping its document (ADR 0101). */
export const connectApp = (
  iframe: HTMLIFrameElement,
  origin: string,
  options?: ConnectOptions
) => connect<LatexApp>(APP, iframe, origin, options);

function connect<T extends EventTarget>(
  surface: Surface,
  iframe: HTMLIFrameElement,
  origin: string,
  { win = window, timeoutMs = TIMEOUT_MS }: ConnectOptions = {}
): Promise<T> {
  const frame = new Frame(surface);
  const life = new AbortController();
  const { signal } = life;
  let connected = false;

  return new Promise((resolve, reject) => {
    const stop = (why: string) => {
      clearTimeout(timer);
      life.abort();
      frame.drop(why);
      reject(new Error(why));
    };
    const timer = setTimeout(
      () =>
        stop(
          `No workbench answered at ${origin}. Does the iframe's page call serveFrame, and is that its origin?`
        ),
      timeoutMs
    );
    const attach = () => {
      const again = connected;
      frame.drop('The iframe loaded again.');
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }: MessageEvent<Reply>) => {
        if ('ready' in data) {
          clearTimeout(timer);
          connected = true;
          if (again) frame.dispatchEvent(new CustomEvent('latex-reloaded'));
          resolve(frame as unknown as T);
        } else frame.hear(data);
      };
      frame.port = port1;
      const g: Greeting = { latexEmulator: 'connect' };
      iframe.contentWindow!.postMessage(g, origin, [port2]);
    };
    /** A frame that starts as we ask greets twice: connect once. */
    let known = '';
    win.addEventListener(
      'message',
      (e) => {
        if (e.source !== iframe.contentWindow || e.origin !== origin) return;
        const said = greeting(e.data);
        if (said === 'refused')
          stop(
            `The iframe's page refuses this one: add ${win.origin} to its hosts.`
          );
        if (said !== 'frame') return;
        const { version, instance } = e.data as {
          version: string;
          instance: string;
        };
        if (major(version) !== major(API_VERSION))
          return stop(
            `The iframe has version ${version} of the interface; this page has ${API_VERSION}.`
          );
        if (instance === known) return;
        known = instance;
        attach();
      },
      { signal }
    );
    Object.assign(frame, { close: () => stop('The connection was closed.') });
    // To whatever is there now: it says nothing, and an iframe that is
    // still loading greets first when it is ready.
    const hello: Greeting = { latexEmulator: 'hello' };
    iframe.contentWindow?.postMessage(hello, '*');
  });
}
