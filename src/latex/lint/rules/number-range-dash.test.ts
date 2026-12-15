import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { numberRangeDash } from './number-range-dash.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/number-range-dash', () => {
  test('a hyphen between numbers is a range: an en dash (--)', () => {
    const src = 'pages 10-15 and years 1990-2000.';
    const ds = check(numberRangeDash, src);
    assert.deepEqual(covered(src, ds), ['10-15', '1990-2000']);
    assert.equal(ds[0].code, 'lint/number-range-dash');
    assert.equal(applyFix(src, ds[0]), 'pages 10--15 and years 1990-2000.');
  });

  test('en dashes, codes with several hyphens, words and math pass', () => {
    for (const src of [
      'pages 10--15',
      'ISBN 978-3-16-148410-0',
      'a 2-D plot',
      'COVID-19',
      '$1-2$',
      '\\label{eq-1-2}',
    ])
      assert.deepEqual(check(numberRangeDash, src), [], src);
  });
});
