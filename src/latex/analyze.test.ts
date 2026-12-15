import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './analyze.ts';

describe('analyze', () => {
  test('lint findings for the source', () => {
    const src = 'See Figure \\ref{a}.';
    const { diagnostics } = analyze(src);
    assert.deepEqual(
      diagnostics.map((d) => d.code),
      ['lint/tie-before-ref']
    );
  });

  test('broken input still gets an analysis, never a throw', () => {
    assert.doesNotThrow(() => analyze('\\begin{center} {unclosed "x" 1-2'));
    assert.deepEqual(
      analyze('\\begin{center} {unclosed "x" 1-2').diagnostics.map(
        (d) => d.code
      ),
      ['lint/straight-quote', 'lint/straight-quote', 'lint/number-range-dash']
    );
  });
});
