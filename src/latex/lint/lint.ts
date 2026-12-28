import type { RootNode } from '../ast/nodes.ts';
import type { Diagnostic } from '../diagnostics.ts';
import type { LintRule } from './types.ts';
import { levelOf } from './style.ts';
import type { StyleProfile } from './style.ts';
import { bannedPhrase } from './rules/banned-phrase.ts';
import { longSentence } from './rules/long-sentence.ts';
import { emDashes } from './rules/em-dashes.ts';
import { requiredSection } from './rules/required-section.ts';
import { houseFormat } from './rules/house-format.ts';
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

/** They say nothing without a style profile (ADR 0071). */
export const STYLE_RULES: readonly LintRule[] = [
  bannedPhrase,
  longSentence,
  emDashes,
  requiredSection,
  houseFormat,
];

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
  ...STYLE_RULES,
];

/** Run every rule the style doesn't switch off; findings in source order. */
export function lint(
  root: RootNode,
  source: string,
  style?: StyleProfile
): Diagnostic[] {
  return LINT_RULES.filter((r) => levelOf(style, r.meta.code) !== 'off')
    .flatMap((r) => r.check(root, { source, style }))
    .sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
}
