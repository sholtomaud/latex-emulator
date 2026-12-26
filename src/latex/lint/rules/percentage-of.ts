import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import {
  DECIMAL,
  INTEGER,
  decimals,
  flatDocument,
  halfUnit,
  toNumber,
} from '../flat-text.ts';

const PERCENT = String.raw`(?<percent>${DECIMAL})\s*%`;
const END = String.raw`(?=\s*[),;])`;

const PATTERNS = [
  // 12 of 40 patients (30%), 12 out of the 40 (30%), 12/40 (30%)
  String.raw`(?<part>${INTEGER})(?:\s+(?:out\s+)?of\s+(?:the\s+)?|\s*/\s*)(?<whole>${INTEGER})(?:\s+[\p{L}-]+){0,3}\s*\(\s*${PERCENT}${END}`,
  // 30% (12/40), 30% (12 of 40)
  String.raw`${PERCENT}\s*\(\s*(?<part>${INTEGER})\s*(?:/|of)\s*(?<whole>${INTEGER})${END}`,
].map((p) => new RegExp(String.raw`(?<![\p{L}\p{N}.,/-])${p}`, 'gu'));

/** A percentage given with its counts must be their ratio (#61). */
export const percentageOf: LintRule = {
  meta: {
    code: 'lint/percentage-of',
    severity: 'warning',
    description: 'A percentage should match the counts it is given with.',
  },
  check(root) {
    const out: Diagnostic[] = [];
    for (const flat of flatDocument(root))
      for (const pattern of PATTERNS)
        for (const m of flat.text.matchAll(pattern)) {
          const { part, whole, percent } = m.groups!;
          if (toNumber(whole) === 0 || toNumber(part) > toNumber(whole))
            continue;
          const actual = (100 * toNumber(part)) / toNumber(whole);
          const places = decimals(percent);
          if (Math.abs(actual - Number(percent)) <= halfUnit(places) + 1e-9)
            continue;
          out.push({
            range: flat.range(m.index, m.index + m[0].length),
            severity: this.meta.severity,
            code: this.meta.code,
            message: `${part} of ${whole} is ${actual.toFixed(places)}%, not ${percent}%.`,
            source: 'lint',
          });
        }
    return out.sort((a, b) => a.range.start - b.range.start);
  },
};
