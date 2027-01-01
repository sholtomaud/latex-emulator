import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AWAY, sinceLine, visited } from './visits.ts';
import type { Snapshot } from './progress.ts';

const seen = (words: number, waiting: string[] = []): Snapshot => ({
  words,
  paragraphs: [],
  sections: [],
  unwritten: [],
  waiting,
  errors: 0,
});
const at = new Date(2027, 0, 3, 9, 15).getTime();

test('the first visit has nothing to compare with', () => {
  const v = visited(visited(undefined, at, seen(10)), at + 1000, seen(500));
  assert.equal(v.before, null);
  assert.equal(sinceLine(v), '');
});

test('a later visit says what changed since the one before, as it goes on', () => {
  let v = visited(undefined, at, seen(100, ['a', 'b']));
  const back = at + 3 * AWAY + AWAY * 3;
  v = visited(v, back, seen(100, ['a', 'b']));
  assert.equal(sinceLine(v), '');
  v = visited(v, back + 60_000, seen(320));
  assert.equal(sinceLine(v), 'Since 3 January: 220 words added · 2 settled');
});

test('the same day, it gives the time', () => {
  const v = visited(visited(undefined, at, seen(1)), at + AWAY + 1, seen(3));
  assert.equal(sinceLine(v), 'Since 09:15: 2 words added');
});
