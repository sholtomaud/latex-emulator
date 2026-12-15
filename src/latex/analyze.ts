import { parse } from './parser/parser.ts';
import { lint } from './lint/lint.ts';
import type { Diagnostic } from './diagnostics.ts';

/**
 * What the language worker computes for a source text (AGENTS §4). Today
 * the lint findings; syntax diagnostics still come from the preview's
 * parse, and spelling and symbols join here later (ADR 0026).
 */
export interface Analysis {
  diagnostics: Diagnostic[];
}

export function analyze(source: string): Analysis {
  const { root } = parse(source);
  return { diagnostics: lint(root, source) };
}
