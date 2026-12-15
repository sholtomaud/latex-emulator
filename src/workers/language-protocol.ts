import { analyze } from '../latex/analyze.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { indexLibrary } from '../references/cite-index.ts';
import type { CiteEntry } from '../references/cite-index.ts';
import { citeLookup } from '../references/cite-lookup.ts';
import type { CiteLookup, CiteLookupMode } from '../references/cite-lookup.ts';

/**
 * Messages between the editor and the language worker (ADR 0026).
 *
 * - `analyze` carries a version; the client drops any answer for an older
 *   one.
 * - `library` gives the worker the references library (file name → .bib
 *   text). It is indexed there, off the main thread, and has no answer.
 * - `cite` asks for the citation key at a cursor and the entries to offer
 *   or show; answered by id.
 */
export interface AnalyzeRequest {
  type: 'analyze';
  version: number;
  source: string;
}

export interface LibraryMessage {
  type: 'library';
  sources: Record<string, string>;
}

export interface CiteRequest {
  type: 'cite';
  id: number;
  source: string;
  offset: number;
  mode: CiteLookupMode;
}

export interface DiagnosticsResponse {
  type: 'diagnostics';
  version: number;
  diagnostics: Diagnostic[];
}

export interface CiteResponse {
  type: 'cite';
  id: number;
  lookup: CiteLookup | null;
}

export type WorkerResponse = DiagnosticsResponse | CiteResponse;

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

function isLibraryMessage(m: unknown): m is LibraryMessage {
  return (
    isRecord(m) &&
    m.type === 'library' &&
    isRecord(m.sources) &&
    Object.values(m.sources).every((v) => typeof v === 'string')
  );
}

function isCiteRequest(m: unknown): m is CiteRequest {
  return (
    isRecord(m) &&
    m.type === 'cite' &&
    typeof m.id === 'number' &&
    typeof m.source === 'string' &&
    typeof m.offset === 'number' &&
    (m.mode === 'complete' || m.mode === 'hover')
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

export function isCiteResponse(m: unknown): m is CiteResponse {
  return (
    isRecord(m) &&
    m.type === 'cite' &&
    typeof m.id === 'number' &&
    (m.lookup === null || isRecord(m.lookup))
  );
}

/**
 * The worker's message handler, holding the indexed library between
 * messages. Returns the answer to send, or null (no answer, or a message
 * it doesn't handle).
 */
export function createResponder(): (m: unknown) => WorkerResponse | null {
  let entries: CiteEntry[] = [];
  return (m) => {
    if (isAnalyzeRequest(m))
      return {
        type: 'diagnostics',
        version: m.version,
        diagnostics: analyze(m.source).diagnostics,
      };
    if (isLibraryMessage(m)) {
      entries = indexLibrary(m.sources);
      return null;
    }
    if (isCiteRequest(m))
      return {
        type: 'cite',
        id: m.id,
        lookup: citeLookup(entries, m.source, m.offset, m.mode),
      };
    return null;
  };
}
