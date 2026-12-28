import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { check, covered } from '../test-helpers.ts';
import { grimmer } from './grimmer.ts';
import { tableMismatch } from './table-mismatch.ts';

const TABLE = `\\begin{table}
\\caption{Yields}\\label{tab:y}
\\begin{tabular}{lrr}
\\hline
Farm & Yield (kg) & Loss \\\\
\\hline
North field & 45.2 & 3.1 \\\\
South field & 38.75 & 2.4 \\\\
Hill & 1,204 & 0.45 \\\\
\\hline
\\end{tabular}
\\end{table}

`;
const found = (text: string, table = TABLE) => {
  const src = table + text;
  return check(tableMismatch, src).map((d) => [
    ...covered(src, [d]),
    d.message,
  ]);
};

describe('lint/table-mismatch', () => {
  test('a number other than the one in the cell the sentence names', () => {
    assert.deepEqual(
      found('The yield of the north field was 47.9 kg (Table~\\ref{tab:y}).'),
      [['47.9', 'The table has 45.2 for North field, Yield, not 47.9.']]
    );
  });

  test('two digits swapped, with only the row named', () => {
    assert.deepEqual(
      found('In Table~\\ref{tab:y}, the south field gave 37.85 and lost 2.4.'),
      [['37.85', 'The table has 38.75 for South field, Yield, not 37.85.']]
    );
  });

  test('the right number in another unit', () => {
    assert.deepEqual(
      found('Table~\\ref{tab:y} shows 45.2~g for the north field.'),
      [['45.2~g', 'The table gives this in kg, not g.']]
    );
  });

  test('a table with one column of numbers needs only the row', () => {
    const one =
      '\\begin{table}\\begin{tabular}{lr}Farm & Yield \\\\ Hill & 5.25 \\\\ Dale & 6.5\\end{tabular}\\label{t}\\end{table}\n\n';
    assert.equal(found('Hill had 7.75 (Table~\\ref{t}).', one).length, 1);
  });

  test('right and rounded numbers, and anything that may be worked out, pass', () => {
    for (const text of [
      'The yield of the north field was 45.2 kg (Table~\\ref{tab:y}).',
      'The yield of the south field was 38.8 (Table~\\ref{tab:y}).',
      'The hill had a yield of 1,204 and a loss of 45\\% (Table~\\ref{tab:y}).',
      // Derived, or not the table's.
      'The north field’s yield was 6.45 higher (Table~\\ref{tab:y}).',
      'On average the north field had a yield of 41.98 (Table~\\ref{tab:y}).',
      // No cell is named, or there is more than one table or number.
      'We measured 47.9 (Table~\\ref{tab:y}).',
      'North field yield: 47.9 and 12.6 (Table~\\ref{tab:y}).',
      'The north field yield was 47.9 (\\ref{tab:y}, \\ref{tab:z}).',
      'The north field yield was 47.9. See Table~\\ref{tab:y}.',
      'The north field yield was 47.9 (Table~\\ref{tab:z}).',
    ])
      assert.deepEqual(found(text), [], text);
  });

  test('tables without a label or numbers are not read', () => {
    assert.deepEqual(
      found(
        'The yield was 47.9 (Table~\\ref{t}).',
        '\\begin{table}\\label{t}\\begin{tabular}{l}None\\end{tabular}\\end{table}\\begin{table}x\\end{table}\n\n'
      ),
      []
    );
  });
});

const rated = (summary: string) =>
  `Answers were on a 5-point scale. They agreed (${summary}).`;

describe('lint/grimmer', () => {
  test('a deviation no whole-number scores can have', () => {
    const src = rated('$M = 3.00$, $SD = 0.20$, $n = 10$');
    const ds = check(grimmer, src);
    assert.deepEqual(covered(src, ds), ['0.20']);
    assert.match(ds[0].message, /average 3\.00 can’t have a standard dev/);
  });

  test('every possible set of scores passes, with either divisor', () => {
    const scores = [1, 2, 3, 4, 5];
    const sets = scores.flatMap((a) =>
      scores.flatMap((b) =>
        scores.flatMap((c) => scores.map((d) => [a, b, c, d]))
      )
    );
    for (const x of sets) {
      const mean = x.reduce((s, v) => s + v) / 4;
      const squares = x.reduce((s, v) => s + (v - mean) ** 2, 0);
      for (const divisor of [3, 4]) {
        const sd = Math.sqrt(squares / divisor).toFixed(2);
        const src = rated(`$M = ${mean.toFixed(2)}$, $SD = ${sd}$, $n = 4$`);
        assert.deepEqual(check(grimmer, src), [], src);
      }
    }
  });

  test('other data, impossible means and results without SD or n pass', () => {
    for (const src of [
      'They agreed ($M = 3.00$, $SD = 0.20$, $n = 10$).',
      rated('$M = 3.03$, $SD = 0.20$, $n = 10$'),
      rated('$M = 3.00$, $n = 10$'),
      rated('$M = 3.00$, $SD = 0.20$'),
      rated('$M = 3.00$, $SD = 0.20$, $n = 1$'),
    ])
      assert.deepEqual(check(grimmer, src), [], src);
  });
});
