import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { matchItems, topicWords } from './match.ts';

const items = [
  { title: 'Research on rivers', summary: 'Research into water.' },
  { title: 'Research on peat', summary: 'Carbon stored in soils.' },
  { title: 'Research on roads', summary: 'Peat is mentioned once.' },
  { title: 'Arts awards', summary: 'Theatre.' },
];
const titles = (words: string[]) =>
  matchItems(words, items).map((m) => m.item.title);

test('topicWords: phrases split at commas and lines, each once', () => {
  assert.deepEqual(topicWords(' soil  carbon, peat;\nPeat\n, the, '), [
    'soil carbon',
    'peat',
  ]);
});

describe('matchItems', () => {
  test('a word in the title comes before one in the summary', () => {
    assert.deepEqual(titles(['peat']), [
      'Research on peat',
      'Research on roads',
    ]);
  });

  test('a phrase needs all its words, in any form', () => {
    assert.deepEqual(titles(['soil carbon']), ['Research on peat']);
    assert.deepEqual(titles(['soil physics']), []);
  });

  test('a rare word outweighs a common one, and the words found are named', () => {
    const [first] = matchItems(['research', 'theatre'], items);
    assert.equal(first.item.title, 'Research on rivers');
    const found = matchItems(['peat', 'research'], items);
    assert.equal(found[0].item.title, 'Research on peat');
    assert.deepEqual(found[0].words, ['peat', 'research']);
    assert.ok(found[0].score > found.at(-1)!.score);
  });

  test('no keywords, or no items, find nothing', () => {
    assert.deepEqual(matchItems([], items), []);
    assert.deepEqual(matchItems(['peat'], []), []);
  });
});
