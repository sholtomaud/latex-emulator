import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAnswer, readEdits, readFindings } from './results.ts';

const FROM = { id: 'words', name: 'Words', checker: 'long' };

test('findings outside the text, or without a message, are left out', () => {
  const find = (v: unknown) => readFindings(v, FROM, 10);
  assert.deepEqual(find('no list'), []);
  const range = { start: 1, end: 3 };
  const found = find([
    { ...range, message: 'A' },
    { ...range, message: ' ' },
    { start: 3, end: 1, message: 'B' },
    { start: 0, end: 11, message: 'C' },
    { start: 0.5, end: 1, message: 'D' },
    null,
    { ...range, message: 'E', severity: 'fatal' },
    { ...range, message: 'F', severity: 'info', code: '../x' },
  ]);
  assert.deepEqual(
    found.map((d) => [d.message, d.severity]),
    [
      ['A (Words)', 'warning'],
      ['E (Words)', 'warning'],
      ['F (Words)', 'info'],
    ]
  );
  assert.ok(found.every((d) => d.code === 'extension/words/long'));
});

test('a finding’s fix is kept when its edits fit', () => {
  const fixes = (fix: unknown) =>
    readFindings([{ start: 0, end: 1, message: 'A', fix }], FROM, 10)[0].fixes;
  assert.deepEqual(
    fixes({ title: 'Cut', edits: [{ start: 0, end: 1, text: '' }] }),
    [{ title: 'Cut', edits: [{ range: { start: 0, end: 1 }, text: '' }] }]
  );
  assert.equal(fixes({ edits: [{ start: 0, end: 1, text: '' }] }), undefined);
  assert.equal(
    fixes({ title: 'Cut', edits: [{ start: 0, end: 99, text: '' }] }),
    undefined
  );
});

test('edits are put in order, and refused when they overlap', () => {
  const a = { start: 0, end: 2, text: 'x' };
  const b = { start: 2, end: 4, text: 'y' };
  assert.deepEqual(readEdits([b, a], 4), [a, b]);
  assert.equal(readEdits([a, { ...b, start: 1 }], 4), null);
  assert.equal(readEdits([{ ...a, text: 3 }], 4), null);
  assert.equal(readEdits([], 4), null);
});

test('a command may answer with words, edits, both or neither', () => {
  assert.deepEqual(readAnswer(null, 4), { message: '', edits: [] });
  assert.deepEqual(readAnswer('Hi', 4), { message: 'Hi', edits: [] });
  assert.deepEqual(readAnswer({ message: 'Hi', edits: [] }, 4), {
    message: 'Hi',
    edits: [],
  });
  assert.throws(() => readAnswer({ edits: 'all' }, 4), /don’t fit/);
});
