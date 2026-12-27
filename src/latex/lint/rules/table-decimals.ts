import type { Diagnostic } from '../../diagnostics.ts';
import { columnCount, columnNumbers, tables } from '../table-rows.ts';
import type { LintRule } from '../types.ts';

/** Fewer rows than this don't show what the column's precision is. */
const MIN_ROWS = 4;

/**
 * One number in a column with fewer decimals than all the others (#61),
 * often a dropped zero: 0.4 among 0.35, 0.28 and 0.61. Not reported when it
 * has as many significant figures as another, which is precision too.
 */
export const tableDecimals: LintRule = {
  meta: {
    code: 'lint/table-decimals',
    severity: 'info',
    description:
      'The numbers in a table column should have the same number of decimals.',
  },
  check(root) {
    const out: Diagnostic[] = [];
    for (const table of tables(root))
      for (let column = 1; column < columnCount(table); column++) {
        const numbers = columnNumbers(table, column);
        if (!numbers || numbers.length < MIN_ROWS) continue;
        const most = Math.max(...numbers.map((n) => n.decimals));
        const [odd, ...more] = numbers.filter((n) => n.decimals < most);
        if (!odd || more.length || odd.decimals === 0) continue;
        if (numbers.some((n) => n !== odd && n.significant === odd.significant))
          continue;
        out.push({
          range: odd.range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `The other numbers in this column have ${most} decimals; ${odd.text} has ${odd.decimals}.`,
          source: 'lint',
        });
      }
    return out;
  },
};
