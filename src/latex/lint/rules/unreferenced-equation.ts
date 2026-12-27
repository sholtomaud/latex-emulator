import type { LintRule } from '../types.ts';
import { equationLabels, namedKeys } from '../equations.ts';

/**
 * A numbered, labelled equation that nothing refers to (#83). Any command
 * that names the label counts, so a reference macro of the author's does
 * too. Equations without a label are left alone: numbering them all is a
 * common house style.
 */
export const unreferencedEquation: LintRule = {
  meta: {
    code: 'lint/unreferenced-equation',
    severity: 'info',
    description: 'A labelled equation that nothing refers to needs no number.',
  },
  check(root, { source }) {
    const named = namedKeys(root, source, (c) => c !== 'label');
    return equationLabels(root, source)
      .filter((e) => e.numbered && !named.has(e.key))
      .map((e) => ({
        range: e.label.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `Nothing refers to the equation “${e.key}”. Refer to it with \\eqref{${e.key}}, or leave out its label and number.`,
        source: 'lint' as const,
      }));
  },
};
