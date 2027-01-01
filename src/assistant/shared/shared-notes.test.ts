import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryNotes, SharedNotes } from './shared-notes.ts';

const texts = (s: SharedNotes) => s.store.getState().notes.map((n) => n.text);

test('each document has its own list, kept until it is deleted', async () => {
  const kept = new MemoryNotes();
  const s = new SharedNotes(kept);
  assert.match((await s.add({ text: 'A', at: 1 }))!, /Another document/);
  await s.openDocument('d');
  assert.equal(await s.add({ text: 'British spelling', at: 1 }), null);
  await s.openDocument('e');
  assert.deepEqual(texts(s), []);
  await s.openDocument('d');
  assert.deepEqual(texts(s), ['British spelling']);
  await s.edit(1, 'American spelling');
  assert.deepEqual((await kept.get('d'))![0].text, 'American spelling');
  assert.match((await s.add({ text: 'B', at: 1 }, 7))!, /no note 7/);
  await s.forget('d');
  assert.equal(await kept.get('d'), undefined);
});

test('said while the list still loads, it joins what was there', async () => {
  const kept = new MemoryNotes();
  await kept.put('d', [{ id: 1, text: 'A', at: 1 }]);
  const s = new SharedNotes(kept);
  void s.openDocument('d');
  await s.add({ text: 'B', at: 2 });
  assert.deepEqual(texts(s), ['A', 'B']);
  // Said of a document that is left before it is noted: not in the next one.
  const late = s.add({ text: 'C', at: 3 });
  const next = s.openDocument('e');
  assert.match((await late)!, /Another document/);
  await next;
  assert.deepEqual(texts(s), []);
});

test('a store that fails keeps the list while the page is open', async () => {
  const fails = async () => {
    throw new Error('no');
  };
  const s = new SharedNotes({ get: fails, put: fails, delete: fails });
  await s.openDocument('d');
  assert.equal(await s.add({ text: 'A', at: 1 }), null);
  assert.deepEqual(texts(s), ['A']);
});
