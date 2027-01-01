import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { LatexWorkbenchElement } from './api.ts';
import { connectApp, connectFrame } from './client.ts';
import { COMMAND_METHODS, LatexCommandFailure } from './embed-commands.ts';
import { APP, COMMANDS } from './frame-protocol.ts';
import { serve, serveFrame } from './frame.ts';

test('the protocol has every command', () => {
  assert.deepEqual([...COMMANDS], COMMAND_METHODS);
});

const HOST = 'https://journal.example';
const FRAME = 'https://latex.example';

/** Two windows that post to each other, as a page and its iframe do. */
class Win extends EventTarget {
  origin: string;
  parent: Win = this;
  constructor(origin: string) {
    super();
    this.origin = origin;
  }
  /** Who posts next: a real window knows its caller. */
  from: Win | null = null;
  postMessage(
    data: unknown,
    targetOrigin: string,
    transfer: MessagePort[] = []
  ) {
    if (targetOrigin !== '*' && targetOrigin !== this.origin) return;
    const source = this.from!;
    const copy = structuredClone({ data, ports: transfer }, { transfer });
    setImmediate(() =>
      this.dispatchEvent(
        Object.assign(new Event('message'), {
          data: copy.data,
          ports: copy.ports,
          origin: source.origin,
          source,
        })
      )
    );
  }
}

class Workbench extends EventTarget {
  value = 'Start.';
  readOnly = false;
  getSource() {
    return this.value;
  }
  setSource(text: string) {
    this.value = text;
  }
  async getNode({ id }: { id: string }) {
    if (id === 'odd') throw new Error('Broken.');
    throw new LatexCommandFailure('not-found', `No ${id}.`);
  }
  secret() {
    return 'no';
  }
}

function pages(hosts = [HOST]) {
  const host = new Win(HOST);
  const frame = new Win(FRAME);
  frame.parent = host;
  host.from = frame;
  frame.from = host;
  const workbench = new Workbench();
  const serve = () =>
    serveFrame(
      workbench as unknown as LatexWorkbenchElement,
      { hosts },
      frame as unknown as Window
    );
  const connect = (origin = FRAME, ms?: number) =>
    connectFrame(
      { contentWindow: frame } as unknown as HTMLIFrameElement,
      origin,
      { win: host as unknown as Window, timeoutMs: ms }
    );
  return { host, frame, workbench, serve, connect };
}
const next = (target: EventTarget, type: string) =>
  new Promise<unknown>((resolve) =>
    target.addEventListener(type, (e) => resolve((e as CustomEvent).detail), {
      once: true,
    })
  );

describe('a workbench in an iframe', () => {
  test('answers calls and passes its events on, whichever page is first', async (t) => {
    for (const first of ['frame', 'host']) {
      const p = pages();
      let stop = first === 'frame' ? p.serve() : () => {};
      const connecting = p.connect();
      if (first === 'host') {
        await new Promise((r) => setTimeout(r, 5));
        stop = p.serve();
      }
      const paper = await connecting;
      t.after(() => (paper.close(), stop()));
      assert.equal(await paper.getSource(), 'Start.');
      await paper.set({ value: 'New.', readOnly: true });
      assert.deepEqual(
        [p.workbench.value, p.workbench.readOnly],
        ['New.', true]
      );
      const heard = next(paper, 'latex-change');
      p.workbench.dispatchEvent(
        new CustomEvent('latex-change', { detail: 'Typed.' })
      );
      assert.equal(await heard, 'Typed.');
    }
  });

  test('failures keep their code', async (t) => {
    const p = pages();
    const stop = p.serve();
    const paper = await p.connect();
    t.after(() => (paper.close(), stop()));
    // Greeted again by the same page: it hasn't loaded again.
    paper.addEventListener('latex-reloaded', () => assert.fail('reloaded'));
    p.frame.postMessage({ latexEmulator: 'hello' }, '*');
    await assert.rejects(paper.getNode({ id: 'x' }), {
      name: 'LatexCommandError',
      code: 'not-found',
      message: 'No x.',
    });
    await assert.rejects(paper.getNode({ id: 'odd' }), {
      code: 'failed',
      message: 'Broken.',
    });
    await assert.rejects(paper.set({ secret: 1 } as object), {
      code: 'invalid-arguments',
      message: /secret/,
    });
    await assert.rejects(paper.insert((() => {}) as unknown as string), {
      code: 'invalid-arguments',
    });
  });

  test('only what is public can be called', async (t) => {
    const p = pages();
    const stop = p.serve();
    t.after(stop);
    const { port1, port2 } = new MessageChannel();
    p.frame.postMessage({ latexEmulator: 'connect' }, FRAME, [port2]);
    const answers: unknown[] = [];
    await new Promise<void>((resolve) => {
      port1.onmessage = (e) => {
        answers.push(e.data);
        if (answers.length === 4) resolve();
      };
      port1.postMessage({ id: 1, method: 'secret', args: [] });
      port1.postMessage({ id: 2, method: 'constructor', args: [] });
      port1.postMessage('junk');
      port1.postMessage({ id: 3, method: 'getSource' });
    });
    port1.close();
    assert.deepEqual(
      answers.slice(1).map((a) => (a as { ok: boolean }).ok),
      [false, false, true]
    );
  });

  test('a page the frame doesn’t list is refused', async (t) => {
    const p = pages(['https://other.example']);
    t.after(p.serve());
    await assert.rejects(p.connect(), /https:\/\/journal\.example.*hosts/);
    // Nor by skipping the greeting.
    const { port1, port2 } = new MessageChannel();
    p.frame.postMessage({ latexEmulator: 'connect' }, FRAME, [port2]);
    let heard = false;
    port1.onmessage = () => (heard = true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(heard, false);
    port1.close();
  });

  test('nor is another window heard, or a frame at another origin', async (t) => {
    const p = pages();
    t.after(p.serve());
    p.frame.from = new Win(HOST); // not the frame's parent
    await assert.rejects(p.connect(FRAME, 20), /No workbench answered/);
    p.frame.from = p.host;
    await assert.rejects(
      p.connect('https://typo.example', 20),
      /No workbench answered at https:\/\/typo\.example/
    );
  });

  test('a frame of another major version is refused', async () => {
    const p = pages();
    p.frame.addEventListener('message', (e) => {
      const { ports } = e as MessageEvent;
      if (!ports.length)
        p.host.postMessage({ latexEmulator: 'frame', version: '9.1.0' }, '*');
    });
    await assert.rejects(p.connect(), /9\.1\.0/);
  });

  test('after the frame loads again, the host is told and goes on', async (t) => {
    const p = pages();
    let stop = p.serve();
    const paper = await p.connect();
    t.after(() => (paper.close(), stop()));
    stop();
    const lost = assert.rejects(paper.getSource(), /loaded again/);
    const again = next(paper, 'latex-reloaded');
    stop = p.serve();
    await lost;
    await again;
    assert.equal(await paper.getSource(), 'Start.');
  });

  test('closed: what waits is refused', async (t) => {
    const p = pages();
    const stop = p.serve();
    t.after(stop);
    const paper = await p.connect();
    const waiting = assert.rejects(paper.getSource(), /closed/);
    paper.close();
    await waiting;
    await assert.rejects(paper.getSource(), /closed/);
  });
});

test('the whole app answers through the same protocol, with its own methods', async (t) => {
  const { host, frame } = pages();
  const app = Object.assign(new EventTarget(), {
    getSource: () => 'The paper.',
    secret: () => 'no',
  });
  const stop = serve(app, APP, { hosts: [HOST] }, frame as unknown as Window);
  const paper = await connectApp(
    { contentWindow: frame } as unknown as HTMLIFrameElement,
    FRAME,
    { win: host as unknown as Window }
  );
  t.after(() => (paper.close(), stop()));
  assert.equal(await paper.getSource(), 'The paper.');
  const detail = { bibFiles: {}, workspace: '{}', images: {} };
  const heard = next(paper, 'latex-paper');
  app.dispatchEvent(new CustomEvent('latex-paper', { detail }));
  assert.deepEqual(await heard, detail);
  const other = paper as unknown as Record<string, unknown>;
  assert.equal(other.secret, undefined);
  assert.equal(other.set, undefined);
});
