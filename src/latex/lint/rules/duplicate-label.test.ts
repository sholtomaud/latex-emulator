import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateLabel } from './duplicate-label.ts';
import { check, covered } from '../test-helpers.ts';

describe('lint/duplicate-label', () => {
  test('every \\label after the first with the same key', () => {
    const src =
      '\\label{a}\\section{S}\\label{b}\\begin{equation}x\\label{a}\\end{equation}\\label{a}';
    const ds = check(duplicateLabel, src);
    assert.deepEqual(covered(src, ds), ['\\label{a}', '\\label{a}']);
    assert.ok(ds[0].range.start > src.indexOf('\\label{b}'));
    assert.equal(ds[0].code, 'lint/duplicate-label');
    assert.equal(ds[0].severity, 'warning');
    assert.match(ds[0].message, /“a”/);
  });

  test('distinct labels, and an empty one, pass', () => {
    for (const src of ['\\label{a}\\label{b}', '\\label{}\\label{}'])
      assert.deepEqual(check(duplicateLabel, src), [], src);
  });
});
