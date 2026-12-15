import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { tieBeforeRef } from './tie-before-ref.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/tie-before-ref', () => {
  test('a breakable space before \\ref, \\eqref, \\pageref, \\cite or \\citep', () => {
    const src =
      'Figure \\ref{a}, (\\eqref{b}) page \\pageref{c} as in \\cite{k} and \\citep{k}.';
    const ds = check(tieBeforeRef, src);
    assert.deepEqual(covered(src, ds), [' ', ' ', ' ', ' ']);
    assert.equal(ds[0].code, 'lint/tie-before-ref');
    assert.equal(ds[0].severity, 'info');
    assert.equal(ds[0].source, 'lint');
    assert.match(ds[0].message, /~/);
    assert.equal(
      applyFix(src, ds[0]),
      src.replace('Figure \\ref', 'Figure~\\ref')
    );
  });

  test('a line break before \\ref is a breakable space too', () => {
    const src = 'see Section\n\\ref{s}';
    const [d] = check(tieBeforeRef, src);
    assert.equal(applyFix(src, d), 'see Section~\\ref{s}');
  });

  test('ties, textual citations and spaces at the start of an argument pass', () => {
    for (const src of [
      'Figure~\\ref{a}',
      'as \\citet{k} showed',
      'by \\citeauthor{k}',
      '\\emph{ \\ref{a}}',
      'x\n\n\\ref{a}',
    ])
      assert.deepEqual(check(tieBeforeRef, src), [], src);
  });
});
