import { parse } from './parser/parser.ts';
import { analyzeDocument } from './document/structure.ts';
import { lint } from './lint/lint.ts';
import { levelOf, styled } from './lint/style.ts';
import type { StyleProfile } from './lint/style.ts';
import { spellCheck } from './spell/spell.ts';
import type { HunspellDictionary } from './spell/hunspell.ts';
import type { Diagnostic } from './diagnostics.ts';
import { documentSections } from './sections.ts';
import type { Section } from './sections.ts';

/**
 * What the language worker computes for a source text (AGENTS §4,
 * ADR 0026): the parser's and the document structure's diagnostics, then
 * the lint findings, then spelling once the dictionary has loaded. The
 * preview reports only what rendering finds
 * (RenderResult.renderDiagnostics).
 */
export interface Analysis {
  diagnostics: Diagnostic[];
  /** The document's top-level parts, for its readiness (ADR 0050). */
  sections: Section[];
}

export interface AnalyzeOptions {
  /** Spell-check the prose against it; no spelling without one. */
  dictionary?: HunspellDictionary;
  /** The document's house style (ADR 0071). */
  style?: StyleProfile;
}

/** Spelling's one code (spell.ts). */
export const SPELLING = 'spell/unknown-word';

export function analyze(
  source: string,
  options: AnalyzeOptions = {}
): Analysis {
  const { dictionary, style } = options;
  const { root, diagnostics } = parse(source);
  return {
    diagnostics: styled(
      [
        ...diagnostics,
        ...analyzeDocument(root).diagnostics,
        ...lint(root, source, style),
        ...(dictionary && levelOf(style, SPELLING) !== 'off'
          ? spellCheck(root, source, dictionary)
          : []),
      ],
      style
    ),
    sections: documentSections(root, source),
  };
}
