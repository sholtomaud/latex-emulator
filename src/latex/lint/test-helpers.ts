import { parse } from '../parser/parser.ts';
import type { Diagnostic } from '../diagnostics.ts';
import type { LintRule } from './types.ts';

/** Test support: run one rule over `src`. */
export function check(rule: LintRule, src: string): Diagnostic[] {
  return rule.check(parse(src).root, { source: src });
}

/** The source text each diagnostic covers. */
export function covered(src: string, ds: Diagnostic[]): string[] {
  return ds.map((d) => src.slice(d.range.start, d.range.end));
}

/** `src` with a diagnostic's first fix applied. */
export function applyFix(src: string, d: Diagnostic): string {
  const edits = [...(d.fixes?.[0]?.edits ?? [])].sort(
    (a, b) => b.range.start - a.range.start
  );
  let out = src;
  for (const e of edits)
    out = out.slice(0, e.range.start) + e.text + out.slice(e.range.end);
  return out;
}
