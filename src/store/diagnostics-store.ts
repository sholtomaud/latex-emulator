import { Store } from '../core/store.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { SourcedDiagnostics } from './diagnostics-merge.ts';

export interface DiagnosticsState {
  /** The exact source the preview's diagnostics were computed for. */
  source: string;
  /** Syntax, reference and bibliography findings, from the preview's render. */
  diagnostics: Diagnostic[];
  /** Lint findings from the language worker (ADR 0026); null without one. */
  lint: SourcedDiagnostics | null;
}

/**
 * Latest diagnostics for the document, from the preview's render and the
 * language worker. The editor shows them as markers once both match what is
 * in the editor (diagnosticsFor).
 */
export const diagnosticsStore = new Store<DiagnosticsState>({
  source: '',
  diagnostics: [],
  lint: null,
});
