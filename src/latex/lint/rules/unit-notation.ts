import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { quantities } from '../units.ts';

/**
 * One unit written two ways (#83): 5 ms and 5 msec, or 3 m/s and
 * 3 m s⁻¹. Reported where the second way first appears.
 */
export const unitNotation: LintRule = {
  meta: {
    code: 'lint/unit-notation',
    severity: 'info',
    description: 'Write one unit one way: not both 5 ms and 5 msec.',
  },
  check(root, { source }) {
    const first = new Map<string, { as: string; shown: string }>();
    const reported = new Set<string>();
    const out: Diagnostic[] = [];
    for (const { flat, unit } of quantities(root)) {
      const see = (of: string, as: string, start: number, end: number) => {
        const shown = flat.text.slice(start, end);
        const seen = first.get(of);
        if (!seen) return void first.set(of, { as, shown });
        if (seen.as === as || reported.has(`${of} ${as}`)) return;
        reported.add(`${of} ${as}`);
        const range = flat.range(start, end);
        const { start: from, end: to } = range;
        out.push({
          range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `This unit is written “${seen.shown}” above and “${shown}” here. Write it one way.`,
          source: 'lint',
          // Only a bare word can be replaced without looking around it.
          ...(source.slice(from, to) === shown && /^[A-Za-z]+$/.test(shown)
            ? {
                fixes: [
                  {
                    title: `Change to ${seen.shown}`,
                    edits: [{ range, text: seen.shown }],
                  },
                ],
              }
            : {}),
        });
      };
      for (const t of unit.tokens)
        see(t.symbol, t.form, t.start, t.start + t.form.length);
      if (unit.style) see(unit.id, unit.style, unit.start, unit.end);
    }
    return out;
  },
};
