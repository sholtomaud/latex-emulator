import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ChangesController, MemoryChanges } from './changes-controller.ts';
import { groupChanges, parseChangeRecord, replaceText } from './changes.ts';
import type { Change, ChangeRecord, TextEdit } from './changes.ts';

/** A stand-in for Monaco: the text, version ids and an undo stack. */
function make(store = new MemoryChanges()) {
  let n = 0;
  let now = 1000;
  let text = '';
  let version = 1;
  let last = 1;
  let readOnly = false;
  const undo: { text: string; version: number }[] = [];
  const run = (edits: TextEdit[]) => {
    if (readOnly) return false;
    undo.push({ text, version });
    text = replaceText(text, edits);
    version = ++last;
    c.applyEdits(edits, text, { version, undoing: false });
    return true;
  };
  const c = new ChangesController({
    store,
    newId: () => `c${++n}`,
    now: () => now++,
    edit: run,
  });
  return {
    c,
    store,
    async open(id: string, source: string) {
      text = source;
      undo.length = 0;
      await c.openDocument(id, source);
    },
    /** The user types over the first `find`. */
    type(find: string, replacement: string) {
      const start = text.indexOf(find);
      assert.ok(start >= 0);
      run([{ start, end: start + find.length, text: replacement }]);
    },
    undo() {
      const to = undo.pop()!;
      const from = text;
      text = to.text;
      version = to.version;
      c.applyEdits([{ start: 0, end: from.length, text }], text, {
        version,
        undoing: true,
      });
    },
    lock: () => (readOnly = true),
    get text() {
      return text;
    },
    get changes() {
      return c.store.getState().changes;
    },
  };
}

const SRC = 'Energy is the currency. Emergy is memory.';

describe('ChangesController', () => {
  test('nothing is recorded until tracking is on', async () => {
    const e = make();
    await e.open('d', SRC);
    e.type('currency', 'coin');
    assert.equal(e.changes.length, 0);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    assert.equal(e.changes.length, 1);
    assert.equal(e.changes[0].old, 'memory');
    assert.equal(e.changes[0].author, 'you');
  });

  test('accept keeps the text; reject puts the old text back, untracked', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('currency', 'coin');
    e.type('memory', 'history');
    const [a, b] = e.changes;
    await e.c.accept(a.group);
    assert.equal(e.text, 'Energy is the coin. Emergy is history.');
    assert.equal(e.c.reject(b.group), true);
    assert.equal(e.text, 'Energy is the coin. Emergy is memory.');
    assert.equal(e.changes.length, 0);
  });

  test('accept all and reject all', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('currency', 'coin');
    e.type('memory', 'history');
    e.c.rejectAll();
    assert.equal(e.text, SRC);
    assert.equal(e.changes.length, 0);
    e.type('memory', 'history');
    await e.c.acceptAll();
    assert.equal(e.changes.length, 0);
    assert.match(e.text, /history/);
  });

  test('undo brings back the changes as they were, authors too', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('currency', 'coin');
    e.undo();
    assert.equal(e.changes.length, 0);
    e.c.suggest({ start: 0, end: 6, text: 'Power', author: 'assistant' });
    const before = e.changes;
    e.c.reject(before[0].group);
    assert.equal(e.text, SRC);
    e.undo();
    assert.deepEqual(e.changes, before);
    assert.equal(e.changes[0].author, 'assistant');
  });

  test('a suggestion is recorded with tracking off, as one entry with its note', async () => {
    const e = make();
    await e.open('d', SRC);
    const ok = e.c.suggest({
      start: 0,
      end: SRC.length,
      text: 'Energy is the coin. Emergy is history.',
      author: 'assistant',
      note: 'Plainer words',
    });
    assert.equal(ok, true);
    assert.equal(e.changes.length, 2);
    assert.equal(e.changes[0].group, e.changes[1].group);
    assert.equal(e.changes[0].note, 'Plainer words');
    assert.equal(e.c.store.getState().focus, e.changes[0].group);
  });

  test('a suggestion keeps the role it was made in; two roles’ never merge', async () => {
    const e = make();
    await e.open('d', SRC);
    const suggest = (start: number, text: string, role: 'chat' | 'review') =>
      e.c.suggest({ start, end: start, text, author: 'assistant', role });
    suggest(0, 'A', 'chat');
    suggest(1, 'B', 'review');
    assert.deepEqual(
      groupChanges(e.changes).map((g) => [g.author, g.role]),
      [
        ['assistant', 'chat'],
        ['assistant', 'review'],
      ]
    );
    await e.c.flush();
    const [record] = await e.store.all();
    assert.deepEqual(parseChangeRecord(record)!.changes, e.changes);
    const odd = { ...record, changes: [{ ...e.changes[0], role: 'poet' }] };
    assert.equal(parseChangeRecord(odd)!.changes[0].role, undefined);
  });

  test('a co-author’s changes: one undo step, each accepted by itself', async () => {
    const e = make();
    await e.open('d', SRC);
    // As the editor does when it shows a document.
    e.c.sourceReplaced(SRC, 1);
    const at = SRC.indexOf('Emergy');
    assert.equal(
      e.c.importChanges([
        {
          edits: [
            { start: 0, end: 6, text: 'Heat' },
            { start: at, end: at + 6, text: 'Entropy' },
          ],
          name: 'Jane',
          at: 5,
        },
        { edits: [{ start: 10, end: 14, text: '' }], name: 'Raj', at: 6 },
      ]),
      true
    );
    assert.equal(e.text, 'Heat is currency. Entropy is memory.');
    assert.deepEqual(
      e.changes.map((c) => [c.author, c.name, c.at, c.old]),
      [
        ['reviewer', 'Jane', 5, 'Energy'],
        ['reviewer', 'Raj', 6, 'the '],
        ['reviewer', 'Jane', 5, 'Emergy'],
      ]
    );
    assert.equal(e.changes[0].group, e.changes[2].group);
    e.c.reject(e.changes[1].group);
    assert.equal(e.text, 'Heat is the currency. Entropy is memory.');
    e.undo();
    e.undo();
    assert.equal(e.text, SRC);
    assert.deepEqual(e.changes, []);
    assert.equal(e.c.importChanges([]), false);
  });

  test('an edit the user already approved is tracked only while tracking', async () => {
    const e = make();
    await e.open('d', SRC);
    e.c.edit({ start: 0, end: 6, text: 'Power', author: 'assistant' });
    assert.equal(e.changes.length, 0);
    await e.c.setTracking(true);
    e.c.edit({ start: 0, end: 5, text: 'Force', author: 'assistant' });
    assert.equal(e.changes[0].author, 'assistant');
    e.type('memory', 'history');
    assert.equal(e.changes[1].author, 'you');
  });

  test('a read-only editor or a bad range changes nothing', async () => {
    const e = make();
    await e.open('d', SRC);
    const s = { text: 'x', author: 'assistant' as const };
    assert.equal(e.c.suggest({ start: 5, end: 2, ...s }), false);
    assert.equal(e.c.suggest({ start: 0, end: 999, ...s }), false);
    assert.equal(e.c.suggest({ start: -1, end: 2, ...s }), false);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    const kept = e.changes;
    e.lock();
    assert.equal(e.c.suggest({ start: 0, end: 6, ...s }), false);
    assert.equal(e.c.reject(kept[0].group), false);
    assert.equal(e.c.reject('no such'), false);
    assert.deepEqual(e.changes, kept);
  });

  test('each document keeps its own changes and its switch', async () => {
    const e = make();
    await e.open('d1', SRC);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    const text = e.text;
    await e.open('d2', 'Other');
    assert.equal(e.changes.length, 0);
    assert.equal(e.c.store.getState().tracking, false);
    await e.open('d1', text);
    assert.equal(e.changes.length, 1);
    assert.equal(e.c.store.getState().tracking, true);
    await e.c.forget('d1');
    assert.equal(await e.store.get('d1'), undefined);
  });

  test('a document without changes stores nothing', async () => {
    const e = make();
    await e.open('d', SRC);
    e.type('memory', 'history');
    await e.c.flush();
    assert.equal(await e.store.get('d'), undefined);
  });

  test('a text changed elsewhere moves the changes with it', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    await e.c.flush();
    await e.open('d', `% note\n${e.text}`);
    const [c] = e.changes;
    assert.equal(e.text.slice(c.start, c.end), 'history');
    // Replaced while open, too (a restore).
    const next = e.text.replace('% note\n', '');
    e.c.sourceReplaced(next, 9);
    const [d] = e.changes;
    assert.equal(next.slice(d.start, d.end), 'history');
  });

  test('switching away while a document loads leaves the new one alone', async () => {
    const store = new MemoryChanges();
    const slow: ChangeRecord = {
      documentId: 'd1',
      source: SRC,
      tracking: true,
      changes: [],
      updatedAt: 1,
    };
    await store.put(slow);
    const e = make(store);
    const first = e.open('d1', SRC);
    const second = e.open('d2', 'Other');
    await Promise.all([first, second]);
    assert.equal(e.c.store.getState().documentId, 'd2');
    assert.equal(e.c.store.getState().tracking, false);
    assert.deepEqual(await store.get('d1'), slow);
  });

  test('typing is saved after a pause', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    assert.equal((await e.store.get('d'))?.changes.length, 0);
    t.mock.timers.tick(500);
    assert.equal((await e.store.get('d'))?.changes.length, 1);
  });

  test('focus', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    const id = e.changes[0].group;
    e.c.caretAt(e.text.indexOf('history') + 1);
    assert.equal(e.c.store.getState().focus, id);
    e.c.caretAt(0);
    assert.equal(e.c.store.getState().focus, null);
    e.c.focus(id);
    await e.c.accept(id);
    assert.equal(e.c.store.getState().focus, null);
  });

  test('a restored record is read, not overwritten by the open one', async () => {
    const e = make();
    await e.open('d', SRC);
    await e.c.setTracking(true);
    e.type('memory', 'history');
    await e.c.flush();
    const restored = {
      ...(await e.store.get('d'))!,
      changes: [],
      updatedAt: 9e9,
    };
    e.type('currency', 'coin');
    e.c.release('d');
    await e.store.put(restored);
    await e.c.openDocument('d', e.text);
    assert.equal(e.changes.length, 0);
    e.c.release('other');
    e.type('history', 'memory');
    await e.c.flush();
    assert.equal((await e.store.get('d'))?.changes.length, 1);
  });
});

describe('another wording for a waiting suggestion (ADR 0092)', () => {
  const suggested = async () => {
    const m = make();
    await m.open('d1', 'Energy is the currency of systems.');
    m.c.suggest({
      start: 14,
      end: 22,
      text: 'coin',
      author: 'assistant',
      role: 'chat',
      note: 'Shorter',
    });
    return { ...m, m, group: m.changes[0].group };
  };

  test('it goes in the text, and still waits with what was there', async () => {
    const { c, m, group } = await suggested();
    assert.equal(c.revise(group, 'money', 'Plainer'), null);
    assert.equal(m.text, 'Energy is the money of systems.');
    const [change, ...others] = m.changes;
    assert.equal(others.length, 0);
    assert.equal(change.group, group);
    assert.equal(change.old, 'currency');
    assert.equal(change.note, 'Plainer');
    assert.equal(change.role, 'chat');
    assert.equal(c.store.getState().focus, group);
    m.undo();
    assert.equal(m.text, 'Energy is the coin of systems.');
    assert.equal(m.changes[0].note, 'Shorter');
    c.reject(group);
    assert.equal(m.text, 'Energy is the currency of systems.');
  });

  test('a suggestion with several changes is reworded as one passage', async () => {
    const m = make();
    await m.open('d1', 'Energy is the currency of all systems.');
    m.c.suggest({
      start: 0,
      end: 38,
      text: 'Emergy is the currency of most systems.',
      author: 'assistant',
    });
    const { group } = m.changes[0];
    assert.equal(m.changes.length, 2);
    assert.deepEqual(m.c.passage(group), {
      start: 0,
      end: 30,
      was: 'Energy is the currency of all',
      now: 'Emergy is the currency of most',
    });
    assert.equal(
      m.c.revise(group, 'Emergy is the currency of all', 'Only that'),
      null
    );
    assert.deepEqual(
      m.changes.map((c) => [c.group, c.old]),
      [[group, 'Energy']]
    );
  });

  test('words added at its edge are in the role it was made in', async () => {
    const { c, m, group } = await suggested();
    assert.equal(c.revise(group, 'gold coin', ''), null);
    assert.deepEqual(
      m.changes.map((x) => [x.group, x.role]),
      [[group, 'chat']]
    );
  });

  test('a deletion can get words in its place', async () => {
    const m = make();
    await m.open('d1', 'Energy is really stored.');
    m.c.suggest({ start: 10, end: 17, text: '', author: 'assistant' });
    assert.equal(m.c.revise(m.changes[0].group, 'often ', ''), null);
    assert.equal(m.text, 'Energy is often stored.');
    assert.equal(m.changes.length, 1);
    assert.equal(m.changes[0].old, 'really ');
  });

  test('refused: settled, the same, the original, or a locked editor', async () => {
    const { c, m, group } = await suggested();
    assert.match(c.revise('gone', 'x', '')!, /accepted or rejected/);
    assert.equal(c.passage('gone'), null);
    assert.match(c.revise(group, 'coin', '')!, /already/);
    assert.match(c.revise(group, 'currency', '')!, /before/);
    m.lock();
    assert.match(c.revise(group, 'money', '')!, /can’t be edited/);
    assert.equal(m.text, 'Energy is the coin of systems.');
  });
});

test('another device’s work arrives with its changes, recording nothing', async () => {
  const d = make();
  await d.open('d1', SRC);
  await d.c.setTracking(true);
  const change: Change = {
    id: 'x',
    group: 'x',
    start: 0,
    end: 5,
    old: 'Energy',
    author: 'you',
    name: 'iPhone',
    at: 1,
  };
  assert.ok(d.c.merge([{ start: 0, end: 6, text: 'Money' }], [change]));
  assert.ok(d.text.startsWith('Money is'));
  assert.deepEqual(d.changes, [change]);
  // No words changed: only what is said about them.
  assert.ok(d.c.merge([], []));
  assert.deepEqual(d.changes, []);
  d.lock();
  assert.equal(d.c.merge([{ start: 0, end: 5, text: 'X' }], []), false);
});
