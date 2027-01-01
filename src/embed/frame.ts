/** The iframe's side of the protocol (frame-protocol.ts, ADR 0056). */
import type { FailureCode } from '../commands/command.ts';
import type { LatexWorkbenchElement } from './api.ts';
import { WORKBENCH, greeting, isObject } from './frame-protocol.ts';
import type { Greeting, Reply, Surface } from './frame-protocol.ts';
import { API_VERSION } from './version.ts';

const refuse = (code: FailureCode, message: string) =>
  Object.assign(new Error(message), { code });

/** Set several properties, or none if one isn't there to set. */
function set(target: EventTarget, allowed: Surface, properties: unknown) {
  const given = Object.entries(isObject(properties) ? properties : {});
  for (const [name] of given)
    if (!allowed.properties.includes(name))
      throw refuse('invalid-arguments', `There is no property ${name}.`);
  for (const [name, value] of given) Reflect.set(target, name, value);
}

async function answer(
  target: EventTarget,
  allowed: Surface,
  method: unknown,
  args: unknown[]
): Promise<unknown> {
  if (method === 'set') return set(target, allowed, args[0]);
  if (typeof method !== 'string' || !allowed.methods.includes(method))
    throw refuse('unknown-command', `There is no method ${String(method)}.`);
  const call = Reflect.get(target, method) as (...args: unknown[]) => unknown;
  return call.apply(target, args);
}

/**
 * Let the page around this one, if its origin is in `hosts`, drive the
 * workbench. Returns how to stop.
 */
export const serveFrame = (
  workbench: LatexWorkbenchElement,
  options: { hosts: string[] },
  win?: Window
): (() => void) => serve(workbench, WORKBENCH, options, win);

/** The same for anything with a surface of its own, such as the app. */
export function serve(
  target: EventTarget,
  allowed: Surface,
  { hosts }: { hosts: string[] },
  win: Window = window
): () => void {
  const life = new AbortController();
  const { signal } = life;
  // To anyone: it says only that this is a workbench, and which version.
  const greet = (g: Greeting) => win.parent.postMessage(g, '*');
  const instance = Math.random().toString(36).slice(2);
  const hello = () =>
    greet({ latexEmulator: 'frame', version: API_VERSION, instance });

  const serveOn = (port: MessagePort) => {
    const send = (reply: Reply) => port.postMessage(reply);
    port.onmessage = async ({ data }) => {
      if (!isObject(data) || typeof data.id !== 'number') return;
      const { id, method, args } = data;
      try {
        const value = await answer(
          target,
          allowed,
          method,
          Array.isArray(args) ? args : []
        );
        send({ id, ok: true, value });
      } catch (e) {
        const { code = 'failed', message = String(e) } = e as {
          code?: FailureCode;
          message?: string;
        };
        send({
          id,
          ok: false,
          // A DOMException's code is a number, and isn't ours.
          code: typeof code === 'string' ? code : 'failed',
          message,
        });
      }
    };
    for (const event of allowed.events)
      target.addEventListener(
        event,
        (e) => send({ event, detail: (e as CustomEvent).detail }),
        { signal }
      );
    signal.addEventListener('abort', () => port.close());
    send({ ready: true, version: API_VERSION });
  };

  win.addEventListener(
    'message',
    (e) => {
      if (e.source !== win.parent) return;
      const said = greeting(e.data);
      const allowed = hosts.includes(e.origin);
      if (said === 'hello')
        if (allowed) hello();
        else greet({ latexEmulator: 'refused' });
      if (said === 'connect' && allowed && e.ports[0]) serveOn(e.ports[0]);
    },
    { signal }
  );
  hello();
  return () => life.abort();
}
