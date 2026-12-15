import type { Diagnostic } from '../latex/diagnostics.ts';

/** Findings tied to the exact text they were computed for. */
export interface SourcedDiagnostics {
  source: string;
  diagnostics: Diagnostic[];
}

/**
 * The diagnostics to show for `text`: the preview's (syntax, references,
 * bibliography) and the language worker's (lint), in source order. Null
 * while either was computed for other text: the editor keeps the markers
 * it has, which Monaco moves with the edits, rather than flicker. `lint`
 * is null when there is no language worker.
 */
export function diagnosticsFor(
  state: SourcedDiagnostics & { lint: SourcedDiagnostics | null },
  text: string
): Diagnostic[] | null {
  const channels = state.lint ? [state, state.lint] : [state];
  if (channels.some((c) => c.source !== text)) return null;
  return channels
    .flatMap((c) => c.diagnostics)
    .sort((a, b) => a.range.start - b.range.start || a.range.end - b.range.end);
}
