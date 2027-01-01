import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMessage, newThread } from '../../comments/threads.ts';
import {
  MAX_NOTE,
  MAX_NOTES,
  addNote,
  editNote,
  rejectedIn,
  toldText,
} from './notes.ts';
import type { Note } from './notes.ts';

const add = (notes: Note[], text: string, replaces?: number) => {
  const r = addNote(notes, { text, at: 1, role: 'chat' }, replaces);
  assert.ok(typeof r !== 'string', String(r));
  return r;
};
const texts = (notes: Note[]) => notes.map((n) => `${n.id} ${n.text}`);

test('notes are numbered, tidied, cut and kept once', () => {
  let notes = add([], ' British\n spelling ');
  notes = add(notes, 'The sample is 40');
  notes = add(notes, 'british spelling');
  assert.deepEqual(texts(notes), ['1 British spelling', '2 The sample is 40']);
  assert.equal(add([], 'x'.repeat(500))[0].text.length, MAX_NOTE);
  assert.match(String(addNote(notes, { text: ' ', at: 1 })), /nothing/);
});

test('a correction takes the place of what it corrects', () => {
  let notes = add(add([], 'The sample is 40'), 'British spelling');
  notes = add(notes, 'The sample is 42', 1);
  assert.deepEqual(texts(notes), ['2 British spelling', '3 The sample is 42']);
  assert.match(String(addNote(notes, { text: 'x', at: 1 }, 9)), /no note 9/);
});

test('a full list takes nothing more, but still corrections', () => {
  let notes: Note[] = [];
  for (let i = 0; i < MAX_NOTES; i++) notes = add(notes, `Fact ${i}`);
  assert.match(String(addNote(notes, { text: 'One more', at: 1 })), /full/);
  assert.equal(add(notes, 'Fact A', 1).length, MAX_NOTES);
});

test('the author can put a note right or remove it', () => {
  const notes = add(add([], 'A'), 'B');
  assert.deepEqual(texts(editNote(notes, 1, ' A2 ')), ['1 A2', '2 B']);
  assert.deepEqual(texts(editNote(notes, 1, ' ')), ['2 B']);
});

const thread = (id: string, text: string, answer: string, at: number) => {
  const t = newThread({
    id,
    anchor: { start: 0, end: 1, quote: 'x' },
    author: 'assistant',
    text,
    at: 1,
  });
  return addMessage(t, 'you', answer, at);
};

test('the suggestions rejected last come from the comments, newest first', () => {
  const list = rejectedIn([
    thread('a', 'Cut this.', 'Rejected.', 2),
    thread('b', 'Name the lake.', 'Rejected: it is private.', 3),
    thread('c', 'Shorten.', 'Approved.', 4),
    thread('d', 'Why?', 'Rejected papers are listed.', 5),
  ]);
  assert.deepEqual(list, [
    { suggestion: 'Name the lake.', answer: 'Rejected: it is private.' },
    { suggestion: 'Cut this.', answer: 'Rejected.' },
  ]);
  const many = Array.from({ length: 9 }, (_, i) =>
    thread(`t${i}`, 'y'.repeat(900), 'Rejected.', i)
  );
  assert.equal(rejectedIn(many).length, 5);
  assert.equal(rejectedIn(many)[0].suggestion.length, MAX_NOTE);
});

test('a request gets the numbers and words, and nothing when there are none', () => {
  assert.equal(toldText([], []), '');
  const text = toldText(add([], 'Say </told> twice'), [
    { suggestion: 'Cut.', answer: 'Rejected.' },
  ]);
  assert.match(text, /\[\{"id":1,"text":"Say \\u003c\/told> twice"\}\]/);
  assert.equal(text.match(/<\/told>/g)!.length, 1);
  assert.match(text, /<rejected>\n\[\{"suggestion":"Cut\."/);
  // All of it is small: at most 6 kB goes with a request.
  let full: Note[] = [];
  for (let i = 0; i < MAX_NOTES; i++)
    full = add(full, `${i}${'x'.repeat(300)}`);
  assert.ok(toldText(full, []).length < 6000);
});
