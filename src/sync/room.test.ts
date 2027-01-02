import assert from 'node:assert';
import { test } from 'node:test';
import { MAX_MESSAGE, MAX_MESSAGES, Room } from './room.ts';
import type { Socket } from './room.ts';

class Heard implements Socket {
  log: string[] = [];
  send(data: string | Uint8Array) {
    this.log.push(typeof data === 'string' ? data : `[${data.join()}]`);
  }
  close(code: number) {
    this.log.push(`closed ${code}`);
  }
}

test('two devices hear when the other is here, and what it says', () => {
  const room = new Room<Heard>();
  const [a, b, c] = [new Heard(), new Heard(), new Heard()];
  room.join('a', a);
  room.message('a', a, Uint8Array.of(0)); // To nobody.
  room.join('b', b);
  room.message('a', a, Uint8Array.of(1, 2));
  assert.strictEqual(room.join('c', c), false);
  room.leave('b', b);
  assert.deepStrictEqual(a.log, ['here', 'gone']);
  assert.deepStrictEqual(b.log, ['here', '[1,2]']);
  assert.deepStrictEqual(c.log, ['closed 4001']);
});

test('a device that comes back takes its own place', () => {
  const room = new Room<Heard>();
  const [a, old, b] = [new Heard(), new Heard(), new Heard()];
  room.restore('a', a);
  room.join('b', old);
  room.join('b', b);
  // The old socket's end, heard late, doesn't put the new one out.
  room.leave('b', old);
  room.message('b', old, Uint8Array.of(7));
  room.message('a', a, Uint8Array.of(1));
  assert.deepStrictEqual(old.log, ['here', 'closed 4000']);
  assert.deepStrictEqual(a.log, ['here', 'here']);
  assert.deepStrictEqual(b.log, ['here', '[1]']);
});

test('carries only enough to arrange a connection', () => {
  for (const too of [
    (r: Room<Heard>, a: Heard) => r.message('a', a, 'text'),
    (r: Room<Heard>, a: Heard) =>
      r.message('a', a, new Uint8Array(MAX_MESSAGE + 1)),
    (r: Room<Heard>, a: Heard) => {
      for (let i = 0; i <= MAX_MESSAGES; i++)
        r.message('a', a, Uint8Array.of(1));
    },
  ]) {
    const room = new Room<Heard>();
    const [a, b] = [new Heard(), new Heard()];
    room.join('a', a);
    room.join('b', b);
    too(room, a);
    assert.strictEqual(a.log.at(-1), 'closed 4002');
    assert.strictEqual(b.log.at(-1), 'gone');
  }
});
