import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AiUseController, MemoryAiUse } from './ai-use-controller.ts';
import type { EditHints } from './ai-use-controller.ts';
import { replaceText } from '../changes/changes.ts';
import type { TextEdit } from '../changes/changes.ts';

const by = { provider: 'local' as const, model: 'm' };

function make(store = new MemoryAiUse()) {
  let id = 0;
  let clock = 100;
  let version = 1;
  const c = new AiUseController({
    store,
    newId: () => `b${++id}`,
    now: () => ++clock,
  });
  /** An edit as the editor reports it. */
  const edit = (edits: TextEdit[], hints?: EditHints) =>
    c.applyEdits(
      edits,
      replaceText(c.store.getState().source, edits),
      { version: ++version, undoing: false },
      hints
    );
  const insert = (start: number, text: string) =>
    c.record({ by, via: 'insert' }, () => edit([{ start, end: start, text }]));
  const goTo = (v: number, source: string, edits: TextEdit[]) =>
    c.applyEdits(edits, source, { version: v, undoing: true });
  const left = () => {
    const { source, blocks } = c.store.getState();
    return blocks.map((b) =>
      b.spans.map((s) => source.slice(s.start, s.end)).join('|')
    );
  };
  return { c, store, edit, insert, goTo, left, version: () => version };
}

describe('AiUseController', () => {
  test('only edits made as the assistant’s are recorded', async () => {
    const { c, edit, insert, left } = make();
    await c.openDocument('d', 'Mine.');
    edit([{ start: 5, end: 5, text: ' Also mine.' }]);
    insert(0, 'Hers. ');
    edit([{ start: 0, end: 0, text: 'x' }]);
    assert.deepEqual(left(), ['Hers. ']);
    const [b] = c.store.getState().blocks;
    assert.deepEqual([b.by, b.via, b.id], [by, 'insert', 'b1']);
  });

  test('a throwing edit doesn’t leave the next one marked', async () => {
    const { c, edit } = make();
    await c.openDocument('d', '');
    assert.throws(() =>
      c.record({ by, via: 'edit' }, () => {
        throw new Error('no');
      })
    );
    edit([{ start: 0, end: 0, text: 'mine' }]);
    assert.deepEqual(c.store.getState().blocks, []);
  });

  test('an accepted inline suggestion, and text copied from the chat', async () => {
    const { c, edit, left } = make();
    await c.openDocument('d', 'So ');
    const seen: string[] = [];
    edit([{ start: 3, end: 3, text: 'it goes.' }], {
      suggested: (_e, source) => {
        seen.push(source);
        return by;
      },
    });
    assert.deepEqual(seen, ['So ']);
    const text = 'Energy flows through every system and degrades.';
    edit([{ start: 0, end: 0, text }], {
      suggested: () => null,
      offered: () => [{ text, by }],
    });
    assert.deepEqual(
      c.store.getState().blocks.map((b) => b.via),
      ['suggestion', 'copied']
    );
    assert.deepEqual(left(), ['it goes.', text]);
  });

  test('undo and redo take the text out and bring it back', async () => {
    const { c, insert, goTo, left, version } = make();
    await c.openDocument('d', 'ab');
    c.sourceReplaced('ab', 1);
    insert(1, 'NEW');
    const after = version();
    goTo(1, 'ab', [{ start: 1, end: 4, text: '' }]);
    assert.deepEqual(left(), ['']);
    goTo(after, 'aNEWb', [{ start: 1, end: 1, text: 'NEW' }]);
    assert.deepEqual(left(), ['NEW']);
    // A version not seen: the ranges just follow the edit.
    goTo(999, 'aNEW', [{ start: 4, end: 5, text: '' }]);
    assert.deepEqual(left(), ['NEW']);
  });

  test('it is kept per document, and found again after a change elsewhere', async () => {
    const { c, store, insert } = make();
    await c.openDocument('d', 'ab');
    const { since } = c.store.getState();
    insert(1, 'NEW');
    await c.openDocument('e', 'other');
    assert.deepEqual(c.store.getState().blocks, []);
    const again = make(store);
    await again.c.openDocument('d', '__aNEWb');
    assert.deepEqual(again.left(), ['NEW']);
    assert.equal(again.c.store.getState().since, since);
    // Opening it again without the text changing keeps it as it was.
    await again.c.openDocument('d', '__aNEWb');
    assert.deepEqual(again.left(), ['NEW']);
  });

  test('a block accepted while the record is being read is kept', async () => {
    const { c, store, insert } = make();
    await c.openDocument('d', 'ab');
    insert(0, 'ONE');
    await c.flush();
    const b = make(store);
    const opening = b.c.openDocument('d', 'ONEab');
    b.insert(5, 'TWO');
    await opening;
    assert.deepEqual(b.left(), ['ONE', 'TWO']);
  });

  test('a document that was switched away from while loading is ignored', async () => {
    const { c } = make();
    const first = c.openDocument('d', 'x');
    const second = c.openDocument('e', 'y');
    await Promise.all([first, second]);
    assert.equal(c.store.getState().documentId, 'e');
  });

  test('a saved version keeps its own ranges', async () => {
    const { c, edit, insert } = make();
    await c.openDocument('d', 'ab');
    insert(1, 'NEW');
    await c.versionSaved('v1', 'aNEWb');
    edit([{ start: 0, end: 4, text: '' }]);
    // Typed on while the version was being saved: ranges in its own text.
    insert(1, 'MORE');
    await c.versionSaved('v2', 'b');
    const v1 = c.versionUse('v1')!;
    assert.deepEqual(
      v1.map((b) => [b.id, b.spans]),
      [['b1', [{ start: 1, end: 4 }]]]
    );
    assert.deepEqual(
      c.versionUse('v2')!.map((b) => b.spans),
      [[], []]
    );
    assert.equal(c.versionUse('v0'), null);
    // Saved again (a version is noted once).
    await c.versionSaved('v1', 'b');
    assert.deepEqual(c.versionUse('v1'), v1);
  });

  test('release and forget', async () => {
    const { c, store, insert } = make();
    await c.openDocument('d', 'ab');
    insert(1, 'NEW');
    await c.flush();
    c.release('d');
    insert(1, 'LOST');
    await c.flush();
    await c.versionSaved('v', 'x');
    assert.equal((await store.all())[0].blocks.length, 1);
    await c.forget('d');
    assert.deepEqual(await store.all(), []);
  });

  test('saves by itself after a pause', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { c, store, insert } = make();
    await c.openDocument('d', 'ab');
    insert(1, 'NEW');
    insert(1, 'NEW');
    t.mock.timers.tick(1000);
    await new Promise((r) => setImmediate(r));
    assert.equal((await store.all())[0].blocks.length, 2);
  });

  test('the text set from outside moves the ranges', async () => {
    const { c, insert, left } = make();
    await c.openDocument('d', 'ab');
    insert(1, 'NEW');
    c.sourceReplaced('__aNEWb', 50);
    assert.deepEqual(left(), ['NEW']);
  });
});
