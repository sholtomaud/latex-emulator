import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { recall } from './recall.ts';
import type { IndexedPaper } from './recall.ts';

const doc = (
  key: string,
  texts: string[],
  vectors?: number[][]
): IndexedPaper => ({
  key,
  title: `Title of ${key}`,
  authors: 'Lee',
  year: '2001',
  basis: 'text',
  source: '',
  passages: texts.map((text, i) => ({ text, page: i + 1 })),
  ...(vectors
    ? { vectors: vectors.map((v) => Float32Array.from(v)), model: 's' }
    : {}),
});
const papers = [
  doc(
    'plants',
    ['Plants grow in light.', 'Methods and materials.'],
    [
      [1, 0],
      [0, 1],
    ]
  ),
  doc(
    'rocks',
    ['Rocks are heavy and do not grow.', 'Light, light, light on rocks.'],
    [
      [0, 1],
      [0.8, 0.6],
    ]
  ),
];

describe('recall', () => {
  test('by words: rare ones count for more, and only matches come back', () => {
    const hits = recall(papers, 'growing plants');
    assert.deepEqual(
      hits.map((h) => [h.key, h.page]),
      [
        ['plants', 1],
        ['rocks', 1],
      ]
    );
    assert.equal(hits[0].text, 'Plants grow in light.');
    assert.equal(hits[0].title, 'Title of plants');
    assert.deepEqual(recall(papers, 'zebra'), []);
    assert.deepEqual(recall(papers, 'the of'), []);
    assert.deepEqual(recall([], 'plants'), []);
  });
  test('by meaning: a passage without the words is found', () => {
    const hits = recall(papers, 'photosynthesis', {
      vector: Float32Array.from([1, 0]),
      model: 's',
    });
    assert.deepEqual(
      hits.map((h) => h.key),
      ['plants', 'rocks']
    );
  });
  test('vectors of another server, or another size, are not compared', () => {
    const q = (model: string, v: number[]) =>
      recall(papers, 'photosynthesis', {
        vector: Float32Array.from(v),
        model,
      });
    assert.deepEqual(q('other', [1, 0]), []);
    assert.deepEqual(q('s', [1, 0, 0]), []);
  });
  test('at most the number asked for, and two of any one paper', () => {
    const many = [doc('a', Array(9).fill('light here')), doc('b', ['light'])];
    assert.deepEqual(
      recall(many, 'light', { limit: 5 })
        .map((h) => h.key)
        .sort(),
      ['a', 'a', 'b']
    );
    assert.equal(recall(many, 'light', { limit: 1 }).length, 1);
  });
});
