import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeProse } from './symbols.ts';

test('escapeProse: characters pdflatex’s text fonts lack are maths', () => {
  assert.equal(escapeProse('p < 0.05'), 'p $<$ 0.05');
  assert.equal(
    escapeProse('α ≤ 5% → β'),
    '$\\alpha$ $\\leq$ 5\\% $\\to$ $\\beta$'
  );
  assert.equal(escapeProse('≤α'), '$\\leq \\alpha$');
});

test('escapeProse: accents, dashes, quotes and text symbols stay text', () => {
  assert.equal(escapeProse('café† — “a” ± 2…'), "café† --- ``a'' ± 2\\ldots{}");
});
