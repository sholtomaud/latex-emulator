import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { quantities } from '../units.ts';

/** “T = ” before a quantity. M and N are a mean and a count, of anything. */
const SYMBOL = /(?<![\p{L}\p{N}\uFFFC\\])([A-LO-Za-mo-z]\d*)\s*=\s*$/u;

/**
 * One symbol with values that can't be the same quantity (#83): T = 300 K,
 * later T = 5 s.
 */
export const symbolUnit: LintRule = {
  meta: {
    code: 'lint/symbol-unit',
    severity: 'info',
    description: 'One symbol should stand for one quantity: not kg, then s.',
  },
  check(root) {
    const first = new Map<string, { dimension: string; shown: string }>();
    const out: Diagnostic[] = [];
    for (const { flat, start, unit } of quantities(root)) {
      const symbol = SYMBOL.exec(
        flat.text.slice(Math.max(0, start - 20), start)
      )?.[1];
      if (!symbol) continue;
      const shown = flat.text.slice(unit.start, unit.end);
      const seen = first.get(symbol);
      if (!seen) first.set(symbol, { dimension: unit.dimension, shown });
      else if (seen.dimension !== unit.dimension)
        out.push({
          range: flat.range(start, unit.end),
          severity: this.meta.severity,
          code: this.meta.code,
          message: `${symbol} is in ${seen.shown} above and in ${shown} here, so it stands for two things. Use another symbol for one of them.`,
          source: 'lint',
        });
    }
    return out;
  },
};
