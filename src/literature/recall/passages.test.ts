import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PASSAGE, splitPassages } from './passages.ts';

describe('splitPassages', () => {
  test('whole sentences, up to the size, keeping the page', () => {
    const sentence = `Word ${'word '.repeat(40).trim()}.`;
    const passages = splitPassages(Array(10).fill(sentence).join(' '), 3);
    assert.ok(passages.length > 1);
    for (const p of passages) {
      assert.ok(p.text.length <= PASSAGE);
      assert.ok(p.text.endsWith('.'));
      assert.equal(p.page, 3);
    }
    assert.equal(
      passages.map((p) => p.text).join(' '),
      Array(10).fill(sentence).join(' ')
    );
  });
  test('abbreviations and decimals don’t end a sentence mid-number', () => {
    assert.deepEqual(
      splitPassages('It rose 0.5 per cent.  Then\nit fell.', null),
      [{ text: 'It rose 0.5 per cent. Then it fell.', page: null }]
    );
  });
  test('text with no sentences is cut at the size', () => {
    const passages = splitPassages('x'.repeat(PASSAGE * 2 + 5), null);
    assert.deepEqual(
      passages.map((p) => p.text.length),
      [PASSAGE, PASSAGE, 5]
    );
  });
  test('nothing in, nothing out', () => {
    assert.deepEqual(splitPassages('  \n ', 1), []);
  });
});
