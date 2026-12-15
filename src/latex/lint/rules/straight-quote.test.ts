import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { straightQuote } from './straight-quote.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/straight-quote', () => {
  test("\" in prose: `` to open, '' to close", () => {
    const src = 'He said "yes" then.';
    const ds = check(straightQuote, src);
    assert.deepEqual(covered(src, ds), ['"', '"']);
    assert.equal(ds[0].code, 'lint/straight-quote');
    assert.equal(applyFix(src, ds[0]), 'He said ``yes" then.');
    assert.equal(applyFix(src, ds[1]), "He said \"yes'' then.");
  });

  test('a quote at the start of a paragraph or after ( opens', () => {
    const src = '"Go" ("now")';
    const ds = check(straightQuote, src);
    assert.deepEqual(
      ds.map((d) => d.fixes![0].edits[0].text),
      ['``', "''", '``', "''"]
    );
  });

  test('TeX quotes, math and verbatim pass', () => {
    for (const src of ["``yes''", '$"$', '\\verb|"x"|'])
      assert.deepEqual(check(straightQuote, src), [], src);
  });
});
