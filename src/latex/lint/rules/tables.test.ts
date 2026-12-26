import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { tableTotal } from './table-total.ts';
import { tableDecimals } from './table-decimals.ts';
import { check, covered } from '../test-helpers.ts';

const table = (...rows: string[]) =>
  `\\begin{tabular}{lrr}\\hline ${rows.join(' \\\\ ')} \\\\ \\hline\\end{tabular}`;

describe('lint/table-total', () => {
  test('a total that isn’t its column’s sum', () => {
    const src = table(
      'Year & 2019 & 2020',
      '\\hline A & 1{,}200 & 10',
      'B & 300 & 20',
      '\\hline \\textbf{Total} & \\textbf{1{,}600} & 30'
    );
    const ds = check(tableTotal, src);
    assert.deepEqual(covered(src, ds), ['1{,}600']);
    assert.match(ds[0].message, /1500/);
  });

  test('without a rule under the header, a row of years is still a header', () => {
    const src = table(
      ' & 2019 & 2020',
      'A & 1 & 10',
      'B & 2 & 20',
      'Total & 4 & 30'
    );
    assert.deepEqual(covered(src, check(tableTotal, src)), ['4']);
  });

  test('a total under a \\cmidrule', () => {
    const src = table('A & 1', 'B & 2', '\\cmidrule(l){2-2} Total & 4');
    assert.deepEqual(covered(src, check(tableTotal, src)), ['4']);
  });

  test('shares that nearly make 100%', () => {
    const src = table('A & 50.0\\%', 'B & 30.0\\%', 'C & 19.0\\%');
    const [d] = check(tableTotal, src);
    assert.equal(covered(src, [d])[0], '19.0\\%');
    assert.match(d.message, /99\.0%/);
  });

  test('sums, rounding, means, gaps and other tables pass', () => {
    for (const src of [
      table('A & 1 & 2', 'B & 3 & 4', 'Total & 4 & 6'),
      table('A & 1.24', 'B & 1.24', 'Total & 2.49'),
      table('A & 33\\%', 'B & 33\\%', 'C & 33\\%'),
      table('A & 33\\%', 'B & 33\\%', 'C & 33\\%', 'Total & 100\\%'),
      table('A & 10 & 35.1', 'B & 20 & 36.2', 'Total & 30 & 35.8'),
      table('A & 1', 'B & n/a', 'Total & 9'),
      table('A & 1', 'B & 2', 'Subtotal & 3', 'C & 4', 'Total & 7'),
      table(
        '\\multicolumn{2}{l}{A} & 1',
        '\\multicolumn{2}{l}{B} & 2',
        'Total & & 3'
      ),
      table('A & 40\\%', 'B & 20\\%', 'C & 10\\%'),
      table('A & 1', 'Total & 2'),
    ])
      assert.deepEqual(check(tableTotal, src), [], src);
  });
});

describe('lint/table-decimals', () => {
  test('one number rounded differently from its column', () => {
    const src = table('A & 0.35', 'B & 0.4', 'C & 0.28', 'D & 0.61');
    const ds = check(tableDecimals, src);
    assert.deepEqual(covered(src, ds), ['0.4']);
    assert.match(ds[0].message, /2 decimals/);
  });

  test('even columns, whole numbers and equal significant figures pass', () => {
    for (const src of [
      table('A & 0.35', 'B & 0.40', 'C & 0.28', 'D & 0.61'),
      table('A & 1.35', 'B & 14.2', 'C & 2.28', 'D & 3.61'),
      table('A & 0.35', 'B & 12', 'C & 0.28', 'D & 0.61'),
      table('A & 0.35', 'B & 0.4', 'C & 0.3', 'D & 0.61'),
      table('A & 0.35', 'B & 0.4'),
    ])
      assert.deepEqual(check(tableDecimals, src), [], src);
  });
});
