import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { walkAll } from '../walk.ts';

/** LaTeX: "Label `a' multiply defined"; \ref then points at the last one. */
export const duplicateLabel: LintRule = {
  meta: {
    code: 'lint/duplicate-label',
    severity: 'warning',
    description: 'Each \\label key should be used once.',
  },
  check(root, { source }) {
    const seen = new Set<string>();
    const out: Diagnostic[] = [];
    walkAll(root, (n) => {
      if (n.kind !== 'command' || n.name !== 'label' || !n.args[0]) return;
      const arg = n.args[0].range;
      const key = source.slice(arg.start + 1, arg.end - 1).trim();
      if (!key) return;
      if (!seen.has(key)) return void seen.add(key);
      out.push({
        range: n.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `The label “${key}” is already used above; references to it will go to the last one.`,
        source: 'lint',
      });
    });
    return out;
  },
};
