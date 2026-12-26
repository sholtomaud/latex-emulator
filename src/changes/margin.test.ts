import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { stackCards } from './margin.ts';

const card = (top: number, height = 20) => ({ top, height });

describe('stackCards', () => {
  test('cards with room sit level with their text', () => {
    assert.deepEqual(stackCards([card(0), card(100)], null, 5), [0, 100]);
  });

  test('cards that would overlap are pushed down', () => {
    assert.deepEqual(
      stackCards([card(10), card(12), card(14), card(200)], null, 5),
      [10, 35, 60, 200]
    );
  });

  test('the card in use stays level; those above move up', () => {
    assert.deepEqual(
      stackCards([card(100), card(102), card(104)], 1, 5),
      [77, 102, 127]
    );
  });

  test('no card goes above the top, even for the one in use', () => {
    assert.deepEqual(
      stackCards([card(0), card(2), card(100)], 1, 5),
      [0, 25, 100]
    );
  });

  test('no cards', () => {
    assert.deepEqual(stackCards([], null, 5), []);
  });
});
