import { analyze } from '../latex/analyze.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

/**
 * Messages between the editor and the language worker (ADR 0026). Every
 * request carries a version; the client drops any answer for an older one.
 */
export interface AnalyzeRequest {
  type: 'analyze';
  version: number;
  source: string;
}

export interface DiagnosticsResponse {
  type: 'diagnostics';
  version: number;
  diagnostics: Diagnostic[];
}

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

export function isDiagnosticsResponse(m: unknown): m is DiagnosticsResponse {
  return (
    isRecord(m) &&
    m.type === 'diagnostics' &&
    typeof m.version === 'number' &&
    Array.isArray(m.diagnostics)
  );
}

/** The worker's answer to a message; null for anything it doesn't handle. */
export function respond(m: unknown): DiagnosticsResponse | null {
  if (!isAnalyzeRequest(m)) return null;
  return {
    type: 'diagnostics',
    version: m.version,
    diagnostics: analyze(m.source).diagnostics,
  };
}
