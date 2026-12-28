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
import { unnumberedReference } from './rules/unnumbered-reference.ts';
import { unreferencedEquation } from './rules/unreferenced-equation.ts';
import { undefinedSymbol } from './rules/undefined-symbol.ts';
import { symbolNotation } from './rules/symbol-notation.ts';
import { subscriptFont } from './rules/subscript-font.ts';
import { symbolRedefined } from './rules/symbol-redefined.ts';
import { symbolUnit } from './rules/symbol-unit.ts';
import { unitSpacing } from './rules/unit-spacing.ts';
import { unitNotation } from './rules/unit-notation.ts';
import { unitFont } from './rules/unit-font.ts';
import { testStatistic } from './rules/test-statistic.ts';
import { percentageOf } from './rules/percentage-of.ts';
import { sampleSize } from './rules/sample-size.ts';
import { grim } from './rules/grim.ts';
import { grimmer } from './rules/grimmer.ts';
import { tableMismatch } from './rules/table-mismatch.ts';
import { tableTotal } from './rules/table-total.ts';
import { tableDecimals } from './rules/table-decimals.ts';

/** Every lint rule (AGENTS §8), one file each in rules/. */
export const LINT_RULES: readonly LintRule[] = [
  tieBeforeRef,
  ellipsis,
  numberRangeDash,
  straightQuote,
  duplicateLabel,
  displayDollars,
  missingPackage,
  unnumberedReference,
  unreferencedEquation,
  undefinedSymbol,
  symbolNotation,
  subscriptFont,
  symbolRedefined,
  symbolUnit,
  unitSpacing,
  unitNotation,
  unitFont,
  testStatistic,
  percentageOf,
  sampleSize,
  grim,
  grimmer,
  tableMismatch,
  tableTotal,
  tableDecimals,
];

/** Run every rule; findings in source order. */
export function lint(root: RootNode, source: string): Diagnostic[] {
  return LINT_RULES.flatMap((r) => r.check(root, { source })).sort(
    (a, b) => a.range.start - b.range.start || a.range.end - b.range.end
  );
}
