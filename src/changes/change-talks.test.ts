import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ChangesController, MemoryChanges } from './changes-controller.ts';
import { replaceText } from './changes.ts';
import type { TextEdit } from './changes.ts';
import { ChangeTalks } from './change-talks.ts';
import {
  CommentsController,
  MemoryThreads,
} from '../comments/comments-controller.ts';
import { awaitsDecision, parseThreads } from '../comments/threads.ts';

const SOURCE = 'Energy is the currency of systems.';

async function setUp() {
  let n = 0;
  let text = SOURCE;
  let version = 1;
  const undo: { text: string; version: number }[] = [];
  const stopped: string[] = [];
  const threads = new MemoryThreads();
  const records = new MemoryChanges();
  const comments = new CommentsController({
    store: threads,
    newId: () => `t${++n}`,
    now: () => 1000,
  });
  const set = (
    edits: TextEdit[],
    next: string,
    v: number,
    undoing: boolean
  ) => {
    text = next;
    version = v;
    // As the editor does: comments first.
    comments.applyEdits(
      edits.map((e) => ({
        offset: e.start,
        removed: e.end - e.start,
        inserted: e.text.length,
      })),
      text
    );
    changes.applyEdits(edits, text, { version, undoing });
  };
  const changes: ChangesController = new ChangesController({
    store: records,
    newId: () => `c${++n}`,
    now: () => 1000,
    edit(edits) {
      undo.push({ text, version });
      set(edits, replaceText(text, edits), version + 10, false);
      return true;
    },
  });
  const talks = new ChangeTalks({
    comments,
    changes,
    settled: (id) => stopped.push(id),
  });
  const open = async (id: string, source = SOURCE) => {
    text = source;
    await Promise.all([
      comments.openDocument(id, source),
      changes.openDocument(id, source),
    ]);
  };
  await open('d1');
  const suggest = (start: number, end: number, to: string, note?: string) => {
    changes.suggest({ start, end, text: to, author: 'assistant', note });
    return changes.store.getState().focus!;
  };
  return {
    comments,
    changes,
    talks,
    threads,
    stopped,
    open,
    suggest,
    undo() {
      const to = undo.pop()!;
      set(
        [{ start: 0, end: text.length, text: to.text }],
        to.text,
        to.version,
        true
      );
    },
    get text() {
      return text;
    },
  };
}

describe('discussing a tracked change (ADR 0092)', () => {
  test('a discussion opens with what the assistant did; once per change', async () => {
    const { talks, comments, suggest } = await setUp();
    const group = suggest(14, 22, 'coin', 'Shorter');
    assert.equal(talks.of(group), null);
    const id = (await talks.start(group))!;
    assert.equal(await talks.start(group), id);
    const thread = talks.of(group)!;
    assert.equal(thread.id, id);
    assert.equal(thread.change, group);
    assert.equal(thread.openedBy, 'you');
    assert.deepEqual(thread.messages, [
      {
        author: 'assistant',
        text: 'Replaced “currency” with “coin”. Shorter',
        at: 1000,
      },
    ]);
    assert.deepEqual(thread.anchor, { start: 14, end: 18, quote: 'coin' });
    // Accept and Reject are the change's own.
    assert.equal(awaitsDecision(thread), false);
    assert.equal(comments.store.getState().threads.length, 1);
    assert.deepEqual(parseThreads(JSON.parse(JSON.stringify([thread]))), [
      thread,
    ]);
    assert.equal(await talks.start('nope'), null);
  });

  test('a deletion is discussed by the words that went', async () => {
    const { talks, suggest } = await setUp();
    const group = suggest(6, 9, '');
    await talks.start(group);
    assert.equal(talks.of(group)!.anchor.quote, ' is');
    assert.equal(talks.of(group)!.messages[0].text, 'Deleted “ is”.');
  });

  test('settling the change closes it and stops the assistant; undo opens it again', async () => {
    const m = await setUp();
    const group = m.suggest(14, 22, 'coin');
    const id = (await m.talks.start(group))!;
    m.changes.reject(group);
    assert.equal(m.talks.of(group)!.status, 'resolved');
    assert.deepEqual(m.stopped, [id]);
    m.undo();
    assert.equal(m.text, 'Energy is the coin of systems.');
    assert.equal(m.talks.of(group)!.status, 'open');
    await m.changes.accept(group);
    assert.equal(m.talks.of(group)!.status, 'resolved');
    assert.equal(m.talks.of(group)!.messages.length, 1);
  });

  test('another wording keeps the discussion, on the new words', async () => {
    const m = await setUp();
    const group = m.suggest(14, 22, 'coin');
    await m.talks.start(group);
    assert.equal(m.changes.revise(group, 'money', ''), null);
    const { anchor, status } = m.talks.of(group)!;
    assert.equal(status, 'open');
    assert.deepEqual([anchor.start, anchor.end], [14, 19]);
    assert.equal(anchor.quote, 'money');
  });

  test('a discussion closed by hand stays closed, and is open once replied to', async () => {
    const m = await setUp();
    const group = m.suggest(14, 22, 'coin');
    const id = (await m.talks.start(group))!;
    await m.comments.resolve(id, true, 'you');
    assert.equal(m.talks.of(group)!.status, 'resolved');
    assert.equal(await m.talks.start(group), id);
    assert.equal(m.talks.of(group)!.status, 'open');
  });

  test('it is there after a reload, whichever is read first', async () => {
    const m = await setUp();
    const group = m.suggest(14, 22, 'coin');
    await m.talks.start(group);
    const text = m.text;
    await m.open('d2', 'Other.');
    assert.equal(m.talks.of(group), null);
    await m.open('d1', text);
    assert.equal(m.talks.of(group)!.status, 'open');
    assert.deepEqual(m.stopped, []);
  });
});
