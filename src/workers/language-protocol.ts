import { analyze } from '../latex/analyze.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { indexLibrary } from '../references/cite-index.ts';
import type { CiteEntry } from '../references/cite-index.ts';

/**
 * Messages between the editor and the language worker (ADR 0026).
 *
 * - `analyze` carries a version; the client drops any answer for an older
 *   one.
 * - `library` gives the worker the references library (file name → .bib
 *   text), also versioned. The worker indexes it, off the main thread, and
 *   sends the entries back: typeahead and hovers match against them on the
 *   main thread, synchronously, because Monaco drops a trigger character
 *   typed while an asynchronous completion request is pending.
 */
export interface AnalyzeRequest {
  type: 'analyze';
  version: number;
  source: string;
}

export interface LibraryRequest {
  type: 'library';
  version: number;
  sources: Record<string, string>;
}

export interface DiagnosticsResponse {
  type: 'diagnostics';
  version: number;
  diagnostics: Diagnostic[];
}

export interface LibraryResponse {
  type: 'library';
  version: number;
  entries: CiteEntry[];
}

export type WorkerResponse = DiagnosticsResponse | LibraryResponse;

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null;

export function isAnalyzeRequest(m: unknown): m is AnalyzeRequest {
  return (
    isRecord(m) &&
    m.type === 'analyze' &&
    typeof m.version === 'number' &&
    typeof m.source === 'string'
  );
}

function isLibraryRequest(m: unknown): m is LibraryRequest {
  return (
    isRecord(m) &&
    m.type === 'library' &&
    typeof m.version === 'number' &&
    isRecord(m.sources) &&
    Object.values(m.sources).every((v) => typeof v === 'string')
  );
}

export function isDiagnosticsResponse(m: unknown): m is DiagnosticsResponse {
  return (
    isRecord(m) &&
    m.type === 'diagnostics' &&
    typeof m.version === 'number' &&
    Array.isArray(m.diagnostics)
  );
}

export function isLibraryResponse(m: unknown): m is LibraryResponse {
  return (
    isRecord(m) &&
    m.type === 'library' &&
    typeof m.version === 'number' &&
    Array.isArray(m.entries)
  );
}

/**
 * The worker's message handler. Returns the answer to send, or null for a
 * message it doesn't handle.
 */
export function createResponder(): (m: unknown) => WorkerResponse | null {
  return (m) => {
    if (isAnalyzeRequest(m))
      return {
        type: 'diagnostics',
        version: m.version,
        diagnostics: analyze(m.source).diagnostics,
      };
    if (isLibraryRequest(m))
      return {
        type: 'library',
        version: m.version,
        entries: indexLibrary(m.sources),
      };
    return null;
  };
}
