import { analyze } from '../latex/analyze.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { indexLibrary } from '../references/cite-index.ts';
import type { HunspellDictionary } from '../latex/spell/hunspell.ts';
import type { CiteEntry } from '../references/cite-index.ts';
import { readProfile } from '../latex/lint/style.ts';
import type { StyleProfile } from '../latex/lint/style.ts';
import type { Section } from '../latex/sections.ts';
import { applyTextEdits, introduced, repair } from '../quality/repair.ts';
import type { FlatEdit, Repair } from '../quality/repair.ts';
import { documentStats } from '../stats/document-stats.ts';
import type { DocumentStats } from '../stats/document-stats.ts';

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
 * - `style` gives the worker the document's house style (ADR 0071); the
 *   latest text is analysed again with it.
 * - `repair` and `try` carry an id and are always answered (ADR 0050):
 *   the rules' own fixes that hold up, and what a proposed edit would
 *   make worse.
 * - `count` carries an id and is always answered (#230): what a text, the
 *   document or a selection, holds.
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

export interface StyleRequest {
  type: 'style';
  /** null: none. */
  style: StyleProfile | null;
}

export interface RepairRequest {
  type: 'repair';
  id: number;
  source: string;
}

export interface TryRequest {
  type: 'try';
  id: number;
  source: string;
  edits: FlatEdit[];
}

export interface CountRequest {
  type: 'count';
  id: number;
  source: string;
}

export interface DiagnosticsResponse {
  type: 'diagnostics';
  version: number;
  diagnostics: Diagnostic[];
  sections: Section[];
}

export interface RepairResponse {
  type: 'repair';
  id: number;
  repair: Repair;
}

export interface TryResponse {
  type: 'try';
  id: number;
  /** The findings the edits would bring. */
  introduced: Diagnostic[];
}

export interface CountResponse {
  type: 'count';
  id: number;
  stats: DocumentStats;
}

export interface LibraryResponse {
  type: 'library';
  version: number;
  entries: CiteEntry[];
}

export type WorkerResponse =
  | DiagnosticsResponse
  | LibraryResponse
  | RepairResponse
  | TryResponse
  | CountResponse;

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

/** A style with only switches has no name. */
function readStyle(v: unknown): StyleProfile | undefined {
  if (!isRecord(v)) return undefined;
  const profile = readProfile({ ...v, name: v.name || '-' });
  return profile ? { ...profile, name: String(v.name ?? '') } : undefined;
}

export function isDiagnosticsResponse(m: unknown): m is DiagnosticsResponse {
  return (
    isRecord(m) &&
    m.type === 'diagnostics' &&
    typeof m.version === 'number' &&
    Array.isArray(m.diagnostics) &&
    Array.isArray(m.sections)
  );
}

function isRepairRequest(m: unknown): m is RepairRequest {
  return (
    isRecord(m) &&
    m.type === 'repair' &&
    typeof m.id === 'number' &&
    typeof m.source === 'string'
  );
}

function isCountRequest(m: unknown): m is CountRequest {
  return (
    isRecord(m) &&
    m.type === 'count' &&
    typeof m.id === 'number' &&
    typeof m.source === 'string'
  );
}

function isTryRequest(m: unknown): m is TryRequest {
  return (
    isRecord(m) &&
    m.type === 'try' &&
    typeof m.id === 'number' &&
    typeof m.source === 'string' &&
    Array.isArray(m.edits)
  );
}

export function isRepairResponse(m: unknown): m is RepairResponse {
  return (
    isRecord(m) &&
    m.type === 'repair' &&
    typeof m.id === 'number' &&
    isRecord(m.repair)
  );
}

export function isTryResponse(m: unknown): m is TryResponse {
  return (
    isRecord(m) &&
    m.type === 'try' &&
    typeof m.id === 'number' &&
    Array.isArray(m.introduced)
  );
}

export function isCountResponse(m: unknown): m is CountResponse {
  return (
    isRecord(m) &&
    m.type === 'count' &&
    typeof m.id === 'number' &&
    isRecord(m.stats)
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

export interface Responder {
  /** The answer to send for a message, or null (not one we handle). */
  respond(m: unknown): WorkerResponse | null;
  /**
   * The spelling dictionary has loaded (it arrives after the first
   * analysis): the latest text's analysis again, now with spelling, or
   * null if nothing was analysed yet.
   */
  setDictionary(d: HunspellDictionary): DiagnosticsResponse | null;
}

/**
 * The worker's message handler, holding the dictionary and the latest
 * analysis request between messages.
 */
export function createResponder(): Responder {
  let dictionary: HunspellDictionary | undefined;
  let latest: AnalyzeRequest | null = null;
  let style: StyleProfile | undefined;
  const answer = (m: AnalyzeRequest): DiagnosticsResponse => ({
    type: 'diagnostics',
    version: m.version,
    ...analyze(m.source, { dictionary, style }),
  });
  const check = (source: string) =>
    analyze(source, { dictionary, style }).diagnostics;
  return {
    respond(m) {
      if (isAnalyzeRequest(m)) {
        latest = m;
        return answer(m);
      }
      if (isRecord(m) && m.type === 'style') {
        style = readStyle(m.style);
        return latest && answer(latest);
      }
      if (isLibraryRequest(m))
        return {
          type: 'library',
          version: m.version,
          entries: indexLibrary(m.sources),
        };
      if (isCountRequest(m))
        return { type: 'count', id: m.id, stats: documentStats(m.source) };
      if (isRepairRequest(m))
        // Without the dictionary: no rule's fix changes a word.
        return {
          type: 'repair',
          id: m.id,
          repair: repair(m.source, (s) => analyze(s, { style }).diagnostics),
        };
      if (isTryRequest(m)) {
        const edited = applyTextEdits(
          m.source,
          m.edits.map(({ start, end, text }) => ({
            range: { start, end },
            text,
          }))
        );
        return {
          type: 'try',
          id: m.id,
          introduced: introduced(
            check(m.source),
            m.source,
            check(edited),
            edited
          ),
        };
      }
      return null;
    },
    setDictionary(d) {
      dictionary = d;
      return latest && answer(latest);
    },
  };
}
