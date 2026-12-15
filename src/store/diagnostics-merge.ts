import type { Diagnostic } from '../latex/diagnostics.ts';

/** Findings tied to the exact text they were computed for. */
export interface SourcedDiagnostics {
  source: string;
  diagnostics: Diagnostic[];
}

/**
 * The diagnostics to show for `text`: the preview's (references,
 * citations, the bibliography) and the language worker's (syntax and
 * lint), in source order, each finding once. Null while either was
 * computed for other text: the editor keeps the markers it has, which
 * Monaco moves with the edits, rather than flicker. `language` is null
 * when there is no language worker; the preview then reports the syntax
 * findings too.
 */
export function diagnosticsFor(
  state: SourcedDiagnostics & { language: SourcedDiagnostics | null },
  text: string
): Diagnostic[] | null {
  const channels = state.language ? [state, state.language] : [state];
  if (channels.some((c) => c.source !== text)) return null;
  const seen = new Set<string>();
  return channels
    .flatMap((c) => c.diagnostics)
    .filter((d) => {
      const id = `${d.code} ${d.range.start} ${d.range.end} ${d.message}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort(
      (a, b) =>
        a.range.start - b.range.start ||
        a.range.end - b.range.end ||
        a.code.localeCompare(b.code)
    );
}
