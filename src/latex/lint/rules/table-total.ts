import type { Diagnostic } from '../../diagnostics.ts';
import { halfUnit } from '../flat-text.ts';
import {
  columnCount,
  columnNumbers,
  tables,
  type TableNumber,
  type TableRow,
} from '../table-rows.ts';
import type { LintRule } from '../types.ts';

const TOTAL = /^(?:total|totals|sum)$/i;
const SUBTOTAL = /sub-?\s?total/i;

const isTotal = (row: TableRow) =>
  TOTAL.test(row.find((c) => c?.text)?.text ?? '');

const sum = (numbers: TableNumber[]) =>
  numbers.reduce((s, n) => s + n.value, 0);

/** How far rounding alone can move the sum of these numbers. */
const slack = (numbers: TableNumber[]) =>
  numbers.reduce((s, n) => s + halfUnit(n.decimals), 0) + 1e-9;

const places = (numbers: TableNumber[]) =>
  Math.max(...numbers.map((n) => n.decimals));

const isYear = (n: TableNumber) =>
  n.decimals === 0 && n.value >= 1900 && n.value <= 2100;

/**
 * What a total should be, or null when it is right or isn't a sum. A first
 * row of numbers may be a heading (years, doses), so the sum without it is
 * right too. A “total” far from the sum is a mean or a rate.
 */
function wrongTotal(numbers: TableNumber[], total: TableNumber) {
  const parts = [numbers];
  if (numbers.length > 2) parts.push(numbers.slice(1));
  // Whole counts aren't rounded; anything else may be.
  const exact = [...numbers, total].every((n) => !n.decimals && !n.percent);
  const right = parts.some(
    (p) => Math.abs(sum(p) - total.value) <= (exact ? 0 : slack([...p, total]))
  );
  if (right) return null;
  const shown =
    parts.length > 1 && isYear(numbers[0]) && !numbers.slice(1).some(isYear)
      ? parts[1]
      : numbers;
  const ratio = total.value / sum(shown);
  return ratio > 0.66 && ratio < 1.5 ? sum(shown).toFixed(places(shown)) : null;
}

/** Shares of a whole that nearly, but beyond rounding, make 100%. */
function wrongShares(numbers: TableNumber[]): string | null {
  if (numbers.length < 3 || !numbers.every((n) => n.percent)) return null;
  const off = Math.abs(sum(numbers) - 100);
  return off > slack(numbers) && off <= 3
    ? sum(numbers).toFixed(places(numbers))
    : null;
}

/** A table's Total row, and a column of percentages, must add up (#61). */
export const tableTotal: LintRule = {
  meta: {
    code: 'lint/table-total',
    severity: 'info',
    description: 'A table’s totals should be the sums of their columns.',
  },
  check(root) {
    const out: Diagnostic[] = [];
    const report = (at: TableNumber, message: string) =>
      out.push({
        range: at.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message,
        source: 'lint',
      });
    for (const table of tables(root)) {
      if (table.some((r) => r.some((c) => c && SUBTOTAL.test(c.text))))
        continue;
      const totals = table.flatMap((r, i) => (isTotal(r) ? [i] : []));
      for (let column = 1; column < columnCount(table); column++) {
        let from = 0;
        for (const at of totals) {
          const total = table[at][column]?.number;
          const numbers = columnNumbers(table.slice(from, at), column);
          from = at + 1;
          if (!total || !numbers || numbers.length < 2) continue;
          const expected = wrongTotal(numbers, total);
          if (expected)
            report(
              total,
              `This column adds up to ${expected}, not ${total.text}.`
            );
        }
        const numbers = totals.length ? null : columnNumbers(table, column);
        const shares = numbers && wrongShares(numbers);
        if (shares)
          report(
            numbers.at(-1)!,
            `The percentages in this column add up to ${shares}%, not 100%.`
          );
      }
    }
    return out.sort((a, b) => a.range.start - b.range.start);
  },
};
