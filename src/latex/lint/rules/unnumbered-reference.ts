import type { LintRule } from '../types.ts';
import { equationLabels, namedKeys } from '../equations.ts';

/** References that print the label's number; \pageref prints a page. */
const PRINTS_NUMBER = /^(eq|auto|c|C|v|name)?ref$/;

/**
 * A \label in an equation without a number (#83). amsmath.sty's
 * \make@display@tag sets \@currentlabel only when it prints a number or a
 * \tag, so \ref prints whatever was numbered last, often the section.
 */
export const unnumberedReference: LintRule = {
  meta: {
    code: 'lint/unnumbered-reference',
    severity: 'warning',
    description: 'An equation that is referred to needs a number.',
  },
  check(root, { source }) {
    const referenced = namedKeys(root, source, (c) => PRINTS_NUMBER.test(c));
    return equationLabels(root, source)
      .filter((e) => !e.numbered && referenced.has(e.key))
      .map((e) => ({
        range: e.label.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `The text refers to “${e.key}”, but this equation has no number, so the reference prints another one, such as the section’s.`,
        source: 'lint' as const,
        ...(e.number.length
          ? { fixes: [{ title: 'Number this equation', edits: e.number }] }
          : {}),
      }));
  },
};
