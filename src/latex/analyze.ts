import { parse } from './parser/parser.ts';
import { analyzeDocument } from './document/structure.ts';
import { lint } from './lint/lint.ts';
import type { Diagnostic } from './diagnostics.ts';

/**
 * What the language worker computes for a source text (AGENTS §4,
 * ADR 0026): the parser's and the document structure's diagnostics, then
 * the lint findings. The preview reports only what rendering finds
 * (RenderResult.renderDiagnostics).
 */
export interface Analysis {
  diagnostics: Diagnostic[];
}

export function analyze(source: string): Analysis {
  const { root, diagnostics } = parse(source);
  return {
    diagnostics: [
      ...diagnostics,
      ...analyzeDocument(root).diagnostics,
      ...lint(root, source),
    ],
  };
}
