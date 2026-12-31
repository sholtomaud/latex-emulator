import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DictationController } from './controller.ts';
import type { DictationDeps, EngineEvents } from './controller.ts';
import type { ModelBytes } from './model.ts';

const FILES: ModelBytes = {
  model: new Uint8Array(1),
  pauses: new Uint8Array(1),
  engine: new Uint8Array(1),
};
const pcm = () => new Float32Array(1);
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setUp(over: Partial<DictationDeps> = {}) {
  const log: string[] = [];
  const written: string[] = [];
  const world = {
    saved: null as ModelBytes | null,
    editable: true,
    sound: (() => {}) as (pcm: Float32Array<ArrayBuffer>) => void,
    unplug: () => {},
    events: null as EngineEvents | null,
    signal: null as AbortSignal | null,
  };
  const d = new DictationController({
    saved: async () => world.saved,
    async download(progress, signal) {
      world.signal = signal;
      progress(1, 2);
      log.push('download');
      world.saved = FILES;
    },
    async engine(_files, events) {
      log.push('engine');
      world.events = events;
      return {
        start: (words) => log.push(`start ${words}`),
        push: () => log.push('push'),
        stop: () => log.push('stop'),
        close: () => log.push('close'),
      };
    },
    async microphone(sound, ended) {
      log.push('open');
      Object.assign(world, { sound, unplug: ended });
      return { close: () => log.push('shut') };
    },
    words: () => ['Odum'],
    insert(text) {
      if (world.editable) written.push(text);
      return world.editable;
    },
    ...over,
  });
  const state = () => d.store.getState();
  const phase = () => state().phase;
  const say = (text: string) =>
    world.events!.heard([{ type: 'commit', words: [{ text }] }]);
  return { d, log, written, world, state, phase, say };
}

/** Turned on, with the model there. */
async function ready(over: Partial<DictationDeps> = {}) {
  const s = setUp(over);
  s.world.saved = FILES;
  await s.d.turnOn(false);
  return s;
}

describe('getting the model', () => {
  test('turning it on downloads it, and says how far it is', async () => {
    const { d, phase, state, log } = setUp();
    const seen: string[] = [];
    d.store.addEventListener('change', () =>
      seen.push(`${phase()} ${state().done}/${state().total}`)
    );
    await d.turnOn(true);
    assert.deepEqual(seen, [
      'missing 0/0',
      'downloading 0/0',
      'downloading 1/2',
      'ready 1/2',
    ]);
    await d.turnOn(true);
    assert.deepEqual(log, ['download']);
  });

  test('one left on from another visit waits to be asked', async () => {
    const { d, phase, log } = setUp();
    await d.turnOn(false);
    assert.equal(phase(), 'missing');
    assert.deepEqual(log, []);
    await d.toggle();
    assert.equal(phase(), 'ready');
    assert.equal((await ready()).phase(), 'ready');
  });

  test('a failure is told, and it can be tried again', async () => {
    let fails = true;
    const { d, state } = setUp({
      async download() {
        if (fails) throw new Error('No connection.');
      },
    });
    await d.turnOn(true);
    assert.equal(state().phase, 'missing');
    assert.equal(state().problem, 'No connection.');
    fails = false;
    await d.toggle();
    assert.equal(state().phase, 'ready');
    assert.equal(state().problem, '');
  });

  test('cancelled or turned off, what comes later changes nothing', async () => {
    for (const how of ['cancelDownload', 'turnOff'] as const) {
      let go = () => {};
      let aborted = false;
      const { d, phase } = setUp({
        async download(progress, signal) {
          signal.addEventListener('abort', () => (aborted = true));
          await new Promise<void>((resolve) => (go = resolve));
          progress(2, 2);
        },
      });
      void d.turnOn(true);
      await settle();
      assert.equal(phase(), 'downloading');
      d[how]();
      go();
      await settle();
      assert.ok(aborted);
      assert.equal(phase(), how === 'turnOff' ? 'off' : 'missing');
      d.cancelDownload();
    }
  });
});

describe('dictating', () => {
  test('final text is written, and the last of it after stopping', async () => {
    const { d, log, written, world, say, state, phase } = await ready();
    await d.toggle();
    assert.equal(phase(), 'listening');
    world.sound(pcm());
    world.events!.heard([
      { type: 'partial', open: [{ text: 'We' }], tail: [] },
    ]);
    assert.equal(state().partial, 'We');
    say('We show this.');
    assert.equal(state().partial, '');
    await d.toggle();
    assert.equal(phase(), 'finishing');
    await d.toggle();
    say('And that.');
    world.events!.stopped();
    assert.equal(phase(), 'ready');
    say('Too late.');
    assert.deepEqual(written, ['We show this.', 'And that.']);
    // The engine stays for the next time.
    await d.toggle();
    assert.deepEqual(log, [
      'open',
      'engine',
      'start Odum',
      'push',
      'shut',
      'stop',
      'open',
      'start Odum',
    ]);
  });

  test('what is said while the engine starts isn’t lost', async () => {
    const { d, log } = await ready({
      async microphone(sound) {
        sound(pcm());
        return { close() {} };
      },
    });
    await d.toggle();
    assert.deepEqual(log, ['engine', 'start Odum', 'push']);
  });

  test('stopped while starting, it stops once it can', async () => {
    const { d, phase } = await ready();
    const started = d.toggle();
    assert.equal(phase(), 'starting');
    await d.toggle();
    await started;
    assert.equal(phase(), 'finishing');
  });

  test('a microphone unplugged ends it', async () => {
    const { d, phase, world } = await ready();
    await d.toggle();
    world.unplug();
    assert.equal(phase(), 'finishing');
  });

  test('no microphone, or an engine that breaks, is told', async () => {
    const refused = await ready({
      async microphone() {
        throw new Error('No microphone was found.');
      },
    });
    await refused.d.toggle();
    assert.equal(refused.state().problem, 'No microphone was found.');
    assert.equal(refused.phase(), 'ready');

    const broken = await ready({
      async engine() {
        throw new Error('no memory');
      },
    });
    await broken.d.toggle();
    assert.match(broken.state().problem, /speech engine stopped: no memory/);
    assert.deepEqual(broken.log, ['open', 'shut']);

    const later = await ready();
    await later.d.toggle();
    later.world.events!.failed('a trap');
    assert.match(later.state().problem, /speech engine stopped: a trap/);
    assert.deepEqual(later.log.slice(-2), ['shut', 'close']);
    await later.d.toggle();
    assert.equal(later.phase(), 'listening');
  });

  test('text that can’t be written is shown, not lost', async () => {
    const { d, world, say, state } = await ready();
    await d.toggle();
    world.editable = false;
    say('We show this.');
    assert.match(state().problem, /can’t be edited now.*“We show this\.”/);
    assert.equal(state().phase, 'ready');
  });

  test('a model the browser cleared is asked for again', async () => {
    const { d, world, state, log } = await ready();
    world.saved = null;
    await d.toggle();
    assert.equal(state().phase, 'missing');
    assert.match(state().problem, /cleared/);
    assert.deepEqual(log, ['open', 'shut']);
  });

  test('turned off while starting, nothing stays open', async () => {
    const { d, log, phase } = await ready();
    const started = d.toggle();
    d.turnOff();
    await started;
    assert.equal(phase(), 'off');
    assert.deepEqual(log, ['open', 'shut']);

    const s = await ready();
    const starting = s.d.toggle();
    while (!s.log.includes('engine')) await Promise.resolve();
    s.d.turnOff();
    await starting;
    assert.deepEqual(s.log, ['open', 'engine', 'shut', 'close']);
  });

  test('turned off, the button does nothing', async () => {
    const { d, log, phase } = setUp();
    await d.toggle();
    d.stop();
    d.turnOff();
    assert.equal(phase(), 'off');
    assert.deepEqual(log, []);
  });
});
