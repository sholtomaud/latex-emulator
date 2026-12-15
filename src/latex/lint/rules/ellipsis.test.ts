import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ellipsis } from './ellipsis.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/ellipsis', () => {
  test('three full stops in prose become \\ldots', () => {
    const src = 'and so on... then. Wait... ok';
    const ds = check(ellipsis, src);
    assert.deepEqual(covered(src, ds), ['...', '...']);
    assert.equal(ds[0].code, 'lint/ellipsis');
    assert.equal(applyFix(src, ds[0]), 'and so on\\ldots{} then. Wait... ok');
  });

  test('a following space or punctuation needs no braces', () => {
    const src = 'Wait... ok';
    assert.equal(applyFix(src, check(ellipsis, src)[0]), 'Wait\\ldots{} ok');
    const end = 'and so on...';
    assert.equal(applyFix(end, check(ellipsis, end)[0]), 'and so on\\ldots');
    const comma = 'a..., b';
    assert.equal(applyFix(comma, check(ellipsis, comma)[0]), 'a\\ldots, b');
  });

  test('math, verbatim, URLs and \\ldots itself pass', () => {
    for (const src of [
      '$1, ..., n$',
      '\\verb|a...b|',
      '\\url{http://x/...}',
      'and so on\\ldots',
      'one. two.',
    ])
      assert.deepEqual(check(ellipsis, src), [], src);
  });
});
