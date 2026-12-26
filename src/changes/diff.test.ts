import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { diffWords } from './diff.ts';

const apply = (old: string, next: string) => {
  let out = old;
  for (const h of diffWords(old, next).reverse())
    out = out.slice(0, h.start) + h.text + out.slice(h.end);
  return out;
};

describe('diffWords', () => {
  test('equal texts differ nowhere', () => {
    assert.deepEqual(diffWords('a b', 'a b'), []);
  });

  test('only the changed words, whole', () => {
    assert.deepEqual(
      diffWords('Energy is the currency.', 'Energy is the current.'),
      [{ start: 14, end: 22, text: 'current' }]
    );
  });

  test('separate changes are separate hunks', () => {
    const hunks = diffWords(
      'The cat sat on the mat today.',
      'The dog sat on the mat yesterday.'
    );
    assert.deepEqual(hunks, [
      { start: 4, end: 7, text: 'dog' },
      { start: 23, end: 28, text: 'yesterday' },
    ]);
  });

  test('changes with only a space between them are one', () => {
    assert.deepEqual(
      diffWords('one red fox runs home', 'one blue dog runs home'),
      [{ start: 4, end: 11, text: 'blue dog' }]
    );
  });

  test('a command is one word', () => {
    assert.deepEqual(
      diffWords('see \\citep{a} now ok', 'see \\citet{a} now ok'),
      [{ start: 4, end: 10, text: '\\citet' }]
    );
  });

  test('insertions and deletions', () => {
    assert.deepEqual(diffWords('a b', 'a very b'), [
      { start: 2, end: 2, text: 'very ' },
    ]);
    assert.deepEqual(diffWords('a very b', 'a b'), [
      { start: 2, end: 7, text: '' },
    ]);
  });

  test('a text with little in common is one replacement', () => {
    const old = 'We looked at the data and it was good.';
    const next = 'Results confirm the hypothesis, strongly.';
    const hunks = diffWords(old, next);
    assert.equal(hunks.length, 1);
    assert.equal(apply(old, next), next);
  });

  test('a very long rewrite falls back to one hunk', () => {
    const old = Array.from({ length: 3000 }, (_, i) => `a${i}`).join(' ');
    const next = Array.from({ length: 3000 }, (_, i) => `b${i}`).join(' ');
    assert.equal(diffWords(old, next).length, 1);
    assert.equal(apply(old, next), next);
  });

  test('applying the hunks always gives the new text', () => {
    const words = ['a', 'b ', ' ', '\\x', '{', '}', '\n', 'é', 'c'];
    let seed = 7;
    const rnd = (n: number) =>
      (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const text = () =>
      Array.from({ length: rnd(14) }, () => words[rnd(words.length)]).join('');
    for (let i = 0; i < 500; i++) {
      const [a, b] = [text(), text()];
      assert.equal(apply(a, b), b);
    }
  });
});
