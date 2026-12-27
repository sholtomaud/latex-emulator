import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../parser/parser.ts';
import { SAMPLE_DOCUMENT } from '../../store/sample-document.ts';
import { LINT_RULES, lint } from './lint.ts';

describe('lint', () => {
  test('every rule has a stable lint/ code, a severity and a description', () => {
    const codes = LINT_RULES.map((r) => r.meta.code);
    assert.equal(new Set(codes).size, codes.length);
    for (const r of LINT_RULES) {
      assert.match(r.meta.code, /^lint\/[a-z-]+$/);
      assert.ok(['error', 'warning', 'info', 'hint'].includes(r.meta.severity));
      assert.ok(r.meta.description.length > 10);
    }
  });

  test('runs every rule, in source order', () => {
    const src = 'See Figure \\ref{a}... "x" 1-2 $$y$$ \\label{a}\\label{a}';
    const ds = lint(parse(src).root, src);
    assert.deepEqual(
      ds.map((d) => d.code),
      [
        'lint/tie-before-ref',
        'lint/ellipsis',
        'lint/straight-quote',
        'lint/straight-quote',
        'lint/number-range-dash',
        'lint/display-dollars',
        'lint/duplicate-label',
      ]
    );
    const starts = ds.map((d) => d.range.start);
    assert.deepEqual(
      starts,
      [...starts].sort((a, b) => a - b)
    );
  });

  test('a clean document has no findings', () => {
    const src = "See Figure~\\ref{a}\\ldots{} ``x'' 1--2 \\[y\\] \\label{a}";
    assert.deepEqual(lint(parse(src).root, src), []);
  });

  test('the starter document has no findings', () => {
    assert.deepEqual(lint(parse(SAMPLE_DOCUMENT).root, SAMPLE_DOCUMENT), []);
  });

  test('the notation and number rules run with the rest', () => {
    const src =
      '\\[a = b\\label{x}\\] \\ref{x}, 1 of 4 (30\\%), $t(28) = 2.20$, $p = .06$';
    const codes = lint(parse(src).root, src).map((d) => d.code);
    for (const code of [
      'lint/unnumbered-reference',
      'lint/percentage-of',
      'lint/test-statistic',
    ])
      assert.ok(codes.includes(code), code);
  });
});
