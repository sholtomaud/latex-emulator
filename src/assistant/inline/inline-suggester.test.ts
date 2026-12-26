import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { InlineSuggester, inlineStatus } from './inline-suggester.ts';
import type { InlineContext } from './inline-context.ts';

const P = 'Energy systems transform ';

/** A suggester whose pause ends when `pass()` is called. */
function make(reply: (c: InlineContext) => Promise<string> | string) {
  const asked: InlineContext[] = [];
  const timers = new Set<() => void>();
  const s = new InlineSuggester({
    ask: async (c) => {
      asked.push(c);
      return reply(c);
    },
    setTimer: (fn) => {
      timers.add(fn);
      return fn;
    },
    clearTimer: (h) => void timers.delete(h as () => void),
  });
  const pass = () => {
    for (const fn of timers) {
      timers.delete(fn);
      fn();
    }
  };
  const suggest = (text: string, signal = new AbortController().signal) =>
    s.suggest(text, text.length, signal);
  return { s, asked, timers, pass, suggest };
}

describe('InlineSuggester', () => {
  test('off: nothing is asked', async () => {
    const { asked, suggest, timers } = make(() => 'heat.');
    assert.equal(await suggest(P), null);
    assert.equal(timers.size, 0);
    assert.equal(asked.length, 0);
  });

  test('on: asks after a pause, once', async () => {
    const { s, asked, pass, suggest } = make(() => 'energy into heat.');
    s.setOn(true);
    const r = suggest(P);
    assert.equal(asked.length, 0);
    pass();
    assert.equal(await r, 'energy into heat.');
    assert.equal(asked.length, 1);
  });

  test('typing along keeps the rest, without asking again', async () => {
    const { s, asked, pass, suggest } = make(() => 'energy into heat.');
    s.setOn(true);
    const r = suggest(P);
    pass();
    await r;
    for (const typed of ['e', 'ene', 'energy', 'energy '])
      assert.equal(
        await suggest(P + typed),
        'energy into heat.'.slice(typed.length)
      );
    // A Backspace along the way brings the letter back.
    assert.equal(await suggest(`${P}en`), 'ergy into heat.');
    assert.equal(asked.length, 1);
    // Accepted, or typed to its end: nothing until the author goes on.
    assert.equal(await suggest(`${P}energy into heat.`), null);
    assert.equal(asked.length, 1);
  });

  test('typing something else asks again', async () => {
    const { s, asked, pass, suggest } = make(() => 'energy into heat.');
    s.setOn(true);
    const r = suggest(P);
    pass();
    await r;
    const next = suggest(`${P}x`);
    pass();
    await next;
    assert.equal(asked.length, 2);
  });

  test('a key typed during the pause cancels the request', async () => {
    const { s, asked, timers, pass, suggest } = make(() => 'heat.');
    s.setOn(true);
    const abort = new AbortController();
    const r = suggest(P, abort.signal);
    abort.abort();
    assert.equal(await r, null);
    assert.equal(timers.size, 0);
    pass();
    assert.equal(asked.length, 0);
    assert.equal(await suggest(P, abort.signal), null);
  });

  test('a reply that arrives after more typing is not shown, and no error', async () => {
    const abort = new AbortController();
    const { s, pass, suggest } = make(() => {
      abort.abort();
      throw new Error('aborted');
    });
    s.setOn(true);
    const r = suggest(P, abort.signal);
    pass();
    assert.equal(await r, null);
    assert.equal(s.store.getState().error, '');
  });

  test('dismissed: the same suggestion doesn’t come back while typing along', async () => {
    const { s, asked, pass, suggest } = make(() => 'energy into heat.');
    s.setOn(true);
    const r = suggest(P);
    pass();
    await r;
    s.dismiss();
    const next = suggest(`${P}e`);
    pass();
    await next;
    assert.equal(asked.length, 2);
  });

  test('a failure pauses it and says why; reset tries again', async () => {
    let fail = true;
    const { s, asked, pass, suggest } = make(() => {
      if (fail) throw new Error('HTTP 429.');
      return 'heat.';
    });
    s.setOn(true);
    const r = suggest(P);
    pass();
    assert.equal(await r, null);
    assert.match(inlineStatus(s.store.getState()), /paused: HTTP 429\./);
    assert.equal(await suggest(`${P}a`), null);
    assert.equal(asked.length, 1);
    fail = false;
    s.reset();
    assert.equal(inlineStatus(s.store.getState()), '');
    const again = suggest(P);
    pass();
    assert.equal(await again, 'heat.');
    s.setOn(false);
    assert.equal(await suggest(P), null);
  });

  test('accepting it, whole or its next words, is told from typing (ADR 0040)', async () => {
    const { s, pass, suggest } = make(() => 'energy into heat.');
    s.setOn(true);
    const edit = (start: number, text: string) => ({ start, end: start, text });
    assert.equal(s.accepts(edit(P.length, 'energy into heat.'), P), false);
    const r = suggest(P);
    pass();
    await r;
    assert.equal(s.accepts(edit(P.length, 'energy into heat.'), P), true);
    assert.equal(s.accepts(edit(P.length, 'energy'), P), true);
    // After typing along.
    assert.equal(
      s.accepts(edit(P.length + 2, 'ergy into heat.'), `${P}en`),
      true
    );
    // A letter typed, other words, elsewhere, or over something.
    assert.equal(s.accepts(edit(P.length, 'e'), P), false);
    assert.equal(s.accepts(edit(P.length, 'other'), P), false);
    assert.equal(s.accepts(edit(0, 'energy'), P), false);
    assert.equal(
      s.accepts({ start: P.length - 1, end: P.length, text: 'energy' }, P),
      false
    );
  });

  test('nowhere to suggest: no request', async () => {
    const { s, asked, timers, suggest } = make(() => 'heat.');
    s.setOn(true);
    assert.equal(await suggest('% a comment about energy '), null);
    assert.equal(timers.size, 0);
    assert.equal(asked.length, 0);
  });
});
