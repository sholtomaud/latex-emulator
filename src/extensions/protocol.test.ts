import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import type { CommandResult } from '../commands/command.ts';
import { ExtensionConnection } from './protocol.ts';
import type { PortLike } from './protocol.ts';

/** A port whose other end is the test. */
class FakePort implements PortLike {
  sent: Record<string, unknown>[] = [];
  closed = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>);
  }
  close() {
    this.closed = true;
  }
  say(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

function connect(
  call: (name: string, args: unknown) => Promise<CommandResult> = async () => ({
    ok: true,
    value: null,
  }),
  startMs = 1000
) {
  const port = new FakePort();
  const problems: string[] = [];
  const connection = new ExtensionConnection(port, {
    call,
    problem: (m) => problems.push(m),
    startMs,
  });
  return { port, problems, connection };
}
const READY = {
  type: 'ready',
  checkers: ['long', 3],
  commands: [],
  tools: 'x',
};

describe('an extension’s connection', () => {
  test('is ready once its code has registered', async () => {
    const { port, connection } = connect();
    port.say(READY);
    assert.deepEqual(await connection.ready, {
      checker: ['long'],
      command: [],
      tool: [],
    });
    connection.close();
  });

  test('runs what it registered, and gives its answer or its error', async () => {
    const { port, connection } = connect();
    port.say(READY);
    const good = connection.run('checker', 'long', { source: '' }, 1000);
    const bad = connection.run('checker', 'long', null, 1000);
    assert.deepEqual(port.sent[0], {
      type: 'run',
      id: 0,
      kind: 'checker',
      name: 'long',
      input: { source: '' },
    });
    port.say({ type: 'result', id: 1, ok: false, message: 'No.' });
    port.say({ type: 'result', id: 0, ok: true, value: [1] });
    port.say({ type: 'result', id: 9, ok: true, value: 'nobody asked' });
    assert.deepEqual(await good, [1]);
    await assert.rejects(bad, /No\./);
    connection.close();
  });

  test('one that doesn’t start, fails or never answers is stopped', async () => {
    const slow = connect(undefined, 5);
    await assert.rejects(slow.connection.ready, /too long/);
    assert.deepEqual(slow.problems, ['It took too long to start.']);
    assert.ok(slow.port.closed);

    const broken = connect();
    broken.port.say({ type: 'error', message: 'x is not defined' });
    await assert.rejects(broken.connection.ready);
    assert.deepEqual(broken.problems, ['x is not defined']);
    // Said once, however it goes on.
    broken.connection.fail('again');
    assert.equal(broken.problems.length, 1);

    const stuck = connect();
    stuck.port.say(READY);
    await assert.rejects(
      stuck.connection.run('checker', 'long', null, 5),
      /didn’t answer/
    );
    assert.equal(stuck.problems.length, 1);
    await assert.rejects(stuck.connection.run('checker', 'long', null, 5));
  });

  test('closing it is no problem, but what waits fails', async () => {
    const { port, problems, connection } = connect();
    port.say(READY);
    const waiting = connection.run('command', 'x', null, 1000);
    connection.close();
    connection.document(null);
    await assert.rejects(waiting, /stopped/);
    assert.deepEqual(problems, []);
    assert.equal(port.sent.length, 1);
  });

  test('its calls to the app are answered, twenty at a time at most', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { port, connection } = connect(async (name, args) => {
      await gate;
      return { ok: true, value: [name, args] };
    });
    port.say({ type: 'call', id: 0, name: 'check' });
    for (let id = 1; id < 21; id++) port.say({ type: 'call', id, name: 'x' });
    port.say({ type: 'call', id: 99, name: 7 });
    port.say('noise');
    port.say(null);
    await wait(0);
    assert.equal(port.sent.length, 1);
    assert.equal(port.sent[0].code, 'unavailable');
    release();
    await wait(0);
    assert.deepEqual(port.sent[1], {
      type: 'answer',
      id: 0,
      ok: true,
      value: ['check', {}],
    });
    connection.document({ name: 'a', source: 'b' });
    assert.equal(port.sent.at(-1)!.type, 'document');
    connection.close();
  });
});
