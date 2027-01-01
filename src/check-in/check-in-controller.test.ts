import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CheckInController,
  GAP,
  PAUSE,
  advised,
} from './check-in-controller.ts';
import type { CheckInDeps, CheckInRecord } from './check-in-controller.ts';
import type { Ledger } from './budget.ts';
import type { FocusItem } from '../focus/focus.ts';

const items = (n: number): FocusItem[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `k${i + 1}`,
    kind: 'question',
    title: `Q${i + 1}?`,
    why: 'Only you.',
    range: null,
    place: '',
  }));
const settled = () => new Promise((r) => setImmediate(r));

function setup(more: Partial<CheckInDeps> = {}) {
  const t = {
    now: new Date(2027, 0, 15).getTime(),
    timer: null as { at: number; fn: () => void } | null,
    asked: [] as string[],
    words: 100,
    waiting: 5,
    paid: true,
    ledger: { limit: 100_000, month: '2027-01', used: 0 } as Ledger,
    reply: async (_signal: AbortSignal) => ({
      text: '{"focus":[{"id":4,"why":"It decides the rest."}],"note":"Good."}',
      tokens: 700 as number | null,
    }),
    records: new Map<string, CheckInRecord>(),
    /** Let time pass, running what falls due. */
    async pass(ms: number) {
      const end = t.now + ms;
      while (t.timer && t.timer.at <= end) {
        const { at, fn } = t.timer;
        t.now = Math.max(t.now, at);
        t.timer = null;
        fn();
        await settled();
      }
      t.now = end;
    },
  };
  const c = new CheckInController({
    look: () => ({
      look: {
        source: '',
        words: t.words,
        sections: [],
        unwritten: [],
        errors: 0,
        items: items(t.waiting),
      },
      goal: null,
    }),
    problem: () => null,
    paid: () => t.paid,
    replyCap: () => 500,
    ask: (_system, message, signal) => {
      t.asked.push(message);
      return t.reply(signal);
    },
    records: {
      get: async (id) => t.records.get(id),
      put: async (id, r) => void t.records.set(id, r),
    },
    lock: async (fn) => fn(),
    readLedger: () => t.ledger,
    writeLedger: (l) => (t.ledger = l),
    now: () => t.now,
    setTimer: (fn, ms) => (t.timer = { at: t.now + ms, fn }),
    clearTimer: () => (t.timer = null),
    ...more,
  });
  return { t, c };
}

test('off, it never asks', async () => {
  const { t, c } = setup();
  await c.openDocument('d', false);
  c.changed();
  await t.pass(10 * GAP);
  await c.askNow();
  assert.equal(t.asked.length, 0);
});

test('it asks after a pause, then only when enough has changed', async () => {
  const { t, c } = setup();
  await c.openDocument('d', true);
  await t.pass(PAUSE - 1);
  assert.equal(t.asked.length, 0);
  await t.pass(1);
  assert.equal(t.asked.length, 1);
  assert.equal(c.store.getState().advice!.note, 'Good.');
  assert.equal(t.ledger.used, 700);
  await t.pass(5 * GAP);
  assert.equal(t.asked.length, 1);
  t.words += 20;
  c.changed();
  await t.pass(5 * GAP);
  assert.equal(t.asked.length, 1);
  t.words += 200;
  c.changed();
  await t.pass(PAUSE);
  assert.equal(t.asked.length, 2);
  assert.match(t.asked[1], /220 words added/);
});

test('typing puts it off, and so does having asked lately', async () => {
  const { t, c } = setup();
  await c.openDocument('d', true);
  for (let i = 0; i < 5; i++) {
    await t.pass(PAUSE / 2);
    c.changed();
  }
  assert.equal(t.asked.length, 0);
  await t.pass(PAUSE);
  assert.equal(t.asked.length, 1);
  t.words += 500;
  c.changed();
  await t.pass(GAP - 1);
  assert.equal(t.asked.length, 1);
  await t.pass(1);
  assert.equal(t.asked.length, 2);
});

test('a page that can’t be seen waits', async () => {
  const { t, c } = setup();
  await c.openDocument('d', true);
  c.setVisible(false);
  await t.pass(GAP);
  assert.equal(t.asked.length, 0);
  c.setVisible(true);
  await t.pass(0);
  assert.equal(t.asked.length, 1);
});

test('with three or fewer waiting there is nothing to choose', async () => {
  const { t, c } = setup();
  t.waiting = 3;
  await c.openDocument('d', true);
  await t.pass(GAP);
  assert.equal(t.asked.length, 0);
  await c.askNow();
  assert.equal(t.asked.length, 1);
  t.waiting = 0;
  await c.askNow();
  assert.equal(t.asked.length, 1);
  assert.match(c.store.getState().problem, /Nothing is waiting/);
});

test('a request that could pass the limit isn’t sent, even when asked for', async () => {
  const { t, c } = setup();
  t.ledger = { ...t.ledger, limit: 1000 };
  await c.openDocument('d', true);
  await t.pass(GAP);
  await c.askNow();
  assert.equal(t.asked.length, 0);
  assert.equal(t.ledger.used, 0);
  assert.match(c.store.getState().problem, /0 of 1,000 tokens used/);
  // A server of the author's own costs nothing.
  t.paid = false;
  await c.askNow();
  assert.equal(t.asked.length, 1);
  assert.equal(t.ledger.used, 0);
});

test('a reply that doesn’t say what it used counts as the most it could', async () => {
  const { t, c } = setup();
  t.reply = async () => ({ text: '{"focus":[{"id":1}]}', tokens: null });
  await c.openDocument('d', true);
  await t.pass(PAUSE);
  assert.ok(t.ledger.used > 1000);
});

test('a failure stops it until the author asks', async () => {
  const { t, c } = setup();
  const works = t.reply;
  t.reply = async () => {
    throw new Error('HTTP 529');
  };
  await c.openDocument('d', true);
  await t.pass(PAUSE);
  assert.equal(c.store.getState().problem, 'HTTP 529');
  t.words += 1000;
  c.changed();
  await t.pass(5 * GAP);
  assert.equal(t.asked.length, 1);
  t.reply = async () => ({ text: 'Hello', tokens: 5 });
  await c.askNow();
  assert.match(c.store.getState().problem, /couldn’t be used/);
  // Another model or key is another chance.
  c.reset();
  assert.equal(c.store.getState().problem, '');
  await t.pass(5 * GAP);
  assert.equal(t.asked.length, 3);
  t.reply = works;
  await c.askNow();
  assert.equal(c.store.getState().problem, '');
});

test('what stands in the way is said, and nothing is sent', async () => {
  const { t, c } = setup({ problem: () => 'Claude needs an API key.' });
  await c.openDocument('d', true);
  await t.pass(PAUSE);
  assert.equal(t.asked.length, 0);
  assert.equal(c.store.getState().problem, 'Claude needs an API key.');
});

test('when the document isn’t worked out yet, it looks again shortly', async () => {
  let ready = false;
  const { t, c } = setup();
  const look = c['deps'].look;
  c['deps'].look = () => (ready ? look() : null);
  await c.openDocument('d', true);
  await c.askNow();
  assert.match(c.store.getState().problem, /Not ready yet/);
  await t.pass(PAUSE);
  assert.equal(t.asked.length, 0);
  ready = true;
  t.waiting = 2;
  t.reply = async () => ({ text: '{"focus":[{"id":1}]}', tokens: 9 });
  await t.pass(PAUSE);
  // Asked for, so it asks though little is waiting.
  assert.equal(t.asked.length, 1);
  assert.equal(c.store.getState().problem, '');
});

test('a browser that can’t keep the count is not trusted with a limit', async () => {
  const { t, c } = setup({ writeLedger: () => undefined });
  await c.openDocument('d', true);
  await c.askNow();
  assert.equal(t.asked.length, 0);
  assert.match(c.store.getState().problem, /doesn’t keep the count/);
});

test('left while waiting for the lock: nothing is sent, the tokens go back', async () => {
  let go = () => {};
  const { t, c } = setup({
    lock: async (fn) => {
      await new Promise<void>((r) => (go = r));
      return fn();
    },
  });
  await c.openDocument('d', true);
  const asked = c.askNow();
  assert.equal(c.store.getState().asking, true);
  c.setOn(false);
  c.setOn(true);
  go();
  await settled();
  assert.ok(t.ledger.used > 0);
  go();
  await asked;
  assert.deepEqual([t.asked.length, t.ledger.used], [0, 0]);
  assert.equal(c.store.getState().asking, false);
  // On again, it goes on.
  assert.ok(t.timer);
});

test('switching off or opening another document drops the answer', async () => {
  for (const leave of [
    (c: CheckInController) => c.setOn(false),
    (c: CheckInController) => void c.openDocument('e', false),
  ]) {
    const { t, c } = setup();
    let stopped = false;
    t.reply = (signal) =>
      new Promise((_, no) =>
        signal.addEventListener('abort', () => {
          stopped = true;
          no(new Error('aborted'));
        })
      );
    await c.openDocument('d', true);
    await t.pass(PAUSE);
    assert.equal(c.store.getState().asking, true);
    leave(c);
    await settled();
    const s = c.store.getState();
    assert.deepEqual(
      [stopped, s.asking, s.advice, s.problem],
      [true, false, null, '']
    );
    assert.equal(t.records.size, 0);
  }
});

test('reopened, it has the last advice and waits for changes', async () => {
  const { t, c } = setup();
  await c.openDocument('d', true);
  await t.pass(PAUSE);
  await c.openDocument('e', false);
  assert.equal(c.store.getState().advice, null);
  await c.openDocument('d', true);
  assert.deepEqual(c.store.getState().advice!.order, ['k4']);
  await t.pass(5 * GAP);
  assert.equal(t.asked.length, 1);
});

test('advice reorders the top 3 and gives its reasons', () => {
  const advice = { order: ['k4'], why: { k4: 'It decides.' }, note: '' };
  assert.deepEqual(
    advised(items(5), advice).map((i) => [i.key, i.why]),
    [
      ['k4', 'It decides.'],
      ['k1', 'Only you.'],
      ['k2', 'Only you.'],
    ]
  );
  assert.equal(advised(items(5), null)[0].key, 'k1');
});
