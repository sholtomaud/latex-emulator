import { Store } from '../core/store.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { Section } from '../latex/sections.ts';
import type { SourcedDiagnostics } from './diagnostics-merge.ts';

/** The language worker's findings, and the document's parts (ADR 0050). */
export type LanguageFindings = SourcedDiagnostics & { sections: Section[] };

export interface DiagnosticsState {
  /** The exact source the preview's diagnostics were computed for. */
  source: string;
  /**
   * Reference, citation and bibliography findings from the preview's
   * render; the syntax findings too when there is no language worker.
   */
  diagnostics: Diagnostic[];
  /** Syntax and lint findings from the language worker (ADR 0026); null without one. */
  language: LanguageFindings | null;
  /** What extensions' checkers found (ADR 0069); null when none runs. */
  extensions: SourcedDiagnostics | null;
}

/**
 * Latest diagnostics for the document, from the preview's render and the
 * language worker. The editor shows them as markers once both match what is
 * in the editor (diagnosticsFor).
 */
export const diagnosticsStore = new Store<DiagnosticsState>({
  source: '',
  diagnostics: [],
  language: null,
  extensions: null,
});
