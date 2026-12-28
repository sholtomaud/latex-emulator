import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countLines } from './line-count.ts';

test('boxes level with each other are one line; superscripts don’t add one', () => {
  const r = (top: number, height = 12) => ({ top, height });
  assert.equal(countLines([]), 0);
  assert.equal(countLines([r(0), r(1), r(-3, 7), r(15), r(15), r(30)]), 3);
  assert.equal(countLines([r(30), r(0), r(5, 0)]), 2);
});
