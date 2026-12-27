import type { EnvironmentNode } from '../../ast/nodes.ts';
import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import {
  INTEGER,
  flatDocument,
  flatten,
  toNumber,
  type FlatText,
} from '../flat-text.ts';
import { walkAll } from '../walk.ts';

const SIZE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])[Nn]\s*=\s*(${INTEGER})|(?<![\p{L}\p{N}.,])(${INTEGER})\s+(?:participants|patients|subjects|respondents|students)\b`,
  'dgu'
);

function sizes(flat: FlatText[]) {
  return flat.flatMap((f) =>
    [...f.text.matchAll(SIZE)].map((m) => {
      const [start, end] = (m.indices![1] ?? m.indices![2])!;
      return { value: toNumber(m[1] ?? m[2]), range: f.range(start, end) };
    })
  );
}

/**
 * The abstract gives a sample size that the text never mentions, though it
 * gives others (#61): one of them was updated without the other.
 */
export const sampleSize: LintRule = {
  meta: {
    code: 'lint/sample-size',
    severity: 'info',
    description: 'The abstract’s sample size should appear in the text.',
  },
  check(root, { source }) {
    let abstract: EnvironmentNode | undefined;
    walkAll(root, (n) => {
      if (n.kind === 'environment' && n.name === 'abstract') abstract ??= n;
    });
    if (!abstract) return [];
    const { start, end } = abstract.range;
    const inText = sizes(flatDocument(root))
      .filter((s) => s.range.start < start || s.range.start >= end)
      .map((s) => s.value);
    if (!inText.length) return [];
    // Any mention will do, in a table or a sum.
    const text = `${source.slice(0, start)} ${source.slice(end)}`;
    const seen = new Set(
      [...text.replaceAll('{,}', ',').matchAll(new RegExp(INTEGER, 'g'))].map(
        (m) => toNumber(m[0])
      )
    );
    const out: Diagnostic[] = [];
    for (const { value, range } of sizes(flatten(abstract.children))) {
      if (seen.has(value)) continue;
      seen.add(value);
      out.push({
        range,
        severity: this.meta.severity,
        code: this.meta.code,
        message: `The abstract’s sample size, ${value}, is nowhere in the text, which gives ${[...new Set(inText)].slice(0, 4).join(', ')}.`,
        source: 'lint',
      });
    }
    return out;
  },
};
