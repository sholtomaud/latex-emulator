import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import {
  DECIMAL,
  INTEGER,
  decimals,
  flatDocument,
  halfUnit,
} from '../flat-text.ts';
import { chiSquaredP, fP, tP, zP } from '../statistics.ts';

const DF = String.raw`\s*(${DECIMAL})\s*`;

/** “t(28) = 2.20, p = .036”, as the APA style sets results. */
const RESULT = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:([tr])\s*\(${DF}\)|(F)\s*\(${DF},${DF}\)|(χ)\s*2?\s*\(${DF}(?:,\s*[Nn]\s*=\s*${INTEGER}\s*)?\)|([zZ]))` +
    String.raw`\s*=\s*[-−]*\s*(${DECIMAL})[\s,;]*p\s*([<>=])\s*(${DECIMAL})`,
  'gu'
);

const ONE_TAILED = /\b(?:one|1)[-\s](?:tailed|sided)\b|\bdirectional\b/i;

const ALPHA = 0.05;

/** p of the statistic's absolute value, or null when it can't be one. */
function pValue(m: RegExpMatchArray): ((value: number) => number) | null {
  const [, tOrR, df, f, df1, df2, chi, dfChi] = m;
  if (f) return (v) => fP(v, Number(df1), Number(df2));
  if (chi) return (v) => chiSquaredP(v, Number(dfChi));
  if (tOrR === 't') return (v) => tP(v, Number(df));
  if (tOrR === 'r') {
    if (Number(m[9]) >= 1) return null;
    // r's t statistic: r √(df / (1 − r²)).
    return (r) =>
      r >= 1 ? 0 : tP(r * Math.sqrt(Number(df) / (1 - r * r)), Number(df));
  }
  return zP;
}

const show = (p: number): string =>
  p < 0.0005 ? 'p < .001' : `p = ${p.toFixed(3).replace(/^0/, '')}`;

/** Whether the reported p-value claims significance at .05, if it says. */
function claims(sign: string, p: number): boolean | null {
  if (sign === '=') return p <= ALPHA;
  if (sign === '<') return p <= ALPHA ? true : null;
  return p >= ALPHA ? false : null;
}

/**
 * Recompute p from its test statistic and degrees of freedom, as statcheck
 * does (Nuijten et al. 2016, doi:10.3758/s13428-015-0664-2; #61). Both
 * numbers may be rounded, and p may be one-tailed if the document mentions
 * such tests. An error that moves p across .05 is a warning.
 */
export const testStatistic: LintRule = {
  meta: {
    code: 'lint/test-statistic',
    severity: 'info',
    description:
      'A p-value should follow from its test statistic and degrees of freedom.',
  },
  check(root, { source }) {
    const oneTailed = ONE_TAILED.test(source);
    const out: Diagnostic[] = [];
    for (const flat of flatDocument(root))
      for (const m of flat.text.matchAll(RESULT)) {
        const [value, sign, reportedText] = m.slice(9);
        const p = pValue(m);
        const reported = Number(reportedText);
        if (!p || reported > 1) continue;
        const slack = halfUnit(decimals(value));
        const high = p(Math.max(0, Number(value) - slack));
        const low = p(Number(value) + slack);
        const tails = oneTailed && !m[3] && !m[6] ? [1, 0.5] : [1];
        const rounding = halfUnit(decimals(reportedText)) + 1e-9;
        const fits = tails.some((k) =>
          sign === '='
            ? k * low <= reported + rounding && k * high >= reported - rounding
            : sign === '<'
              ? k * low < reported
              : k * high > reported
        );
        if (fits) continue;
        const actual = p(Number(value));
        const claimed = claims(sign, reported);
        const flips = claimed !== null && claimed !== actual <= ALPHA;
        const end = m.index + m[0].length;
        const statistic = m[0].slice(0, m[0].lastIndexOf('p'));
        out.push({
          range: flat.range(m.index, end),
          severity: flips ? 'warning' : this.meta.severity,
          code: this.meta.code,
          message: `${statistic.replace(/[\s,;]+$/, '')} gives ${show(actual)}, not p ${sign} ${reportedText}${flips ? ', which changes whether it is significant at .05' : ''}.`,
          source: 'lint',
        });
      }
    return out;
  },
};
