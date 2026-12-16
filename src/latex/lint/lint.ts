import type { RootNode } from '../ast/nodes.ts';
import type { Diagnostic } from '../diagnostics.ts';
import type { LintRule } from './types.ts';
import { tieBeforeRef } from './rules/tie-before-ref.ts';
import { ellipsis } from './rules/ellipsis.ts';
import { numberRangeDash } from './rules/number-range-dash.ts';
import { straightQuote } from './rules/straight-quote.ts';
import { duplicateLabel } from './rules/duplicate-label.ts';
import { displayDollars } from './rules/display-dollars.ts';
import { missingPackage } from './rules/missing-package.ts';

/** Every lint rule (AGENTS §8), one file each in rules/. */
export const LINT_RULES: readonly LintRule[] = [
  tieBeforeRef,
  ellipsis,
  numberRangeDash,
  straightQuote,
  duplicateLabel,
  displayDollars,
  missingPackage,
];

/** Run every rule; findings in source order. */
export function lint(root: RootNode, source: string): Diagnostic[] {
  return LINT_RULES.flatMap((r) => r.check(root, { source })).sort(
    (a, b) => a.range.start - b.range.start || a.range.end - b.range.end
  );
}
