import type { LintRule } from '../types.ts';
import { quantities } from '../units.ts';

/** A space goes between a number and its unit (SI brochure 5.4.3; #83). */
export const unitSpacing: LintRule = {
  meta: {
    code: 'lint/unit-spacing',
    severity: 'info',
    description: 'Put a space between a number and its unit: 5\\,kg.',
  },
  check(root) {
    return quantities(root)
      .filter((q) => q.joined && q.flat.text[q.unit.end] !== '-')
      .map(({ flat, start, number, unit }) => {
        const { start: at } = flat.range(unit.start, unit.end);
        const { form } = unit.tokens[0];
        return {
          range: flat.range(start, unit.end),
          severity: this.meta.severity,
          code: this.meta.code,
          message: `Put a space between a number and its unit: ${number}\\,${form}. The thin space \\, also keeps them on one line.`,
          source: 'lint' as const,
          fixes: [
            {
              title: `Change to ${number}\\,${form}`,
              edits: [{ range: { start: at, end: at }, text: '\\,' }],
            },
          ],
        };
      });
  },
};
