/**
 * An extension's code in a frame that can reach nothing (ADR 0069):
 * sandboxed without its origin, so no storage, cookies or access to the
 * page; with a policy that allows no request; and in desktop Chrome in a process
 * of its own, so a loop there doesn't stop the app. All it has is the port.
 */
import frameHtml from './frame.html?raw';
import { EXTENSION_API } from './manifest.ts';
import { ExtensionConnection } from './protocol.ts';
import type { ConnectionDeps } from './protocol.ts';

/** The app's colours, which a view should look at home in. */
const THEME = [
  '--boba-bg',
  '--boba-surface',
  '--boba-border',
  '--boba-text',
  '--boba-text-muted',
  '--boba-accent',
];

function theme(): Record<string, string> {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(THEME.map((n) => [n, style.getPropertyValue(n)]));
}

export interface FrameOptions extends ConnectionDeps {
  code: string;
  /** The view to show, in this parent; without one the frame is hidden. */
  view?: { element: string; title: string; parent: HTMLElement };
}

export interface ExtensionFrame {
  connection: ExtensionConnection;
  close(): void;
}

export function openFrame(o: FrameOptions): ExtensionFrame {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = o.view?.title ?? 'Extension';
  if (!o.view) {
    // Drawn off screen rather than display: none, which slows its timers.
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText =
      'position:fixed;width:1px;height:1px;left:-10px;top:0;border:0;visibility:hidden';
  }
  const { port1, port2 } = new MessageChannel();
  const close = () => {
    connection.close();
    frame.remove();
  };
  const connection = new ExtensionConnection(port1, {
    ...o,
    problem(message) {
      frame.remove();
      o.problem(message);
    },
  });
  let loads = 0;
  frame.addEventListener('load', () => {
    // It loads once. A second time, its code tried to go somewhere else.
    if (loads++)
      return connection.fail('It tried to open another page in its frame.');
    frame.contentWindow!.postMessage(
      {
        api: EXTENSION_API,
        code: o.code,
        view: o.view?.element ?? null,
        theme: theme(),
      },
      // The frame has no origin to name.
      '*',
      [port2]
    );
  });
  frame.srcdoc = frameHtml.replaceAll('__NONCE__', crypto.randomUUID());
  (o.view?.parent ?? document.body).append(frame);
  return { connection, close };
}
