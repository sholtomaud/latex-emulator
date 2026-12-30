/**
 * What an extension's code answers, checked before the app uses it
 * (ADR 0069): a checker's findings and a command's edits. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import type { Diagnostic, DiagnosticFix } from '../latex/diagnostics.ts';

const MAX_FINDINGS = 500;
const MAX_EDITS = 200;
const MAX_INSERT = 50_000;
const SEVERITIES = ['error', 'warning', 'info', 'hint'] as const;

const object = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

function rangeIn(o: Record<string, unknown>, length: number) {
  const { start, end } = o;
  return Number.isInteger(start) &&
    Number.isInteger(end) &&
    (start as number) >= 0 &&
    (end as number) >= (start as number) &&
    (end as number) <= length
    ? { start: start as number, end: end as number }
    : null;
}

/** Edits that lie in the text and don't overlap, first to last; or null. */
export function readEdits(value: unknown, length: number): TextEdit[] | null {
  if (!Array.isArray(value) || !value.length || value.length > MAX_EDITS)
    return null;
  const edits: TextEdit[] = [];
  for (const v of value) {
    const o = object(v);
    const range = rangeIn(o, length);
    if (!range || typeof o.text !== 'string' || o.text.length > MAX_INSERT)
      return null;
    edits.push({ ...range, text: o.text });
  }
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  return edits.some((e, i) => i && e.start < edits[i - 1].end) ? null : edits;
}

/** A checker's findings as diagnostics; what isn't one is left out. */
export function readFindings(
  value: unknown,
  from: { id: string; name: string; checker: string },
  length: number
): Diagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_FINDINGS).flatMap((v): Diagnostic[] => {
    const o = object(v);
    const range = rangeIn(o, length);
    const message = text(o.message, 500);
    if (!range || !message) return [];
    const fix = object(o.fix);
    const edits = readEdits(fix.edits, length);
    const title = text(fix.title, 100);
    const fixes: DiagnosticFix[] =
      edits && title
        ? [
            {
              title,
              edits: edits.map(({ start, end, text: t }) => ({
                range: { start, end },
                text: t,
              })),
            },
          ]
        : [];
    return [
      {
        range,
        severity: SEVERITIES.find((s) => s === o.severity) ?? 'warning',
        code: `extension/${from.id}/${from.checker}`,
        message: `${message} (${from.name})`,
        source: 'lint',
        ...(fixes.length ? { fixes } : {}),
      },
    ];
  });
}

export interface CommandAnswer {
  message: string;
  /** Offsets into the text the command was given. */
  edits: TextEdit[];
}

/** What a command says and wants changed; an Error when that can't be. */
export function readAnswer(value: unknown, length: number): CommandAnswer {
  if (value === undefined || value === null) return { message: '', edits: [] };
  if (typeof value === 'string')
    return { message: text(value, 1000), edits: [] };
  const o = object(value);
  const message = text(o.message, 1000);
  if (o.edits === undefined || (Array.isArray(o.edits) && !o.edits.length))
    return { message, edits: [] };
  const edits = readEdits(o.edits, length);
  if (!edits)
    throw new Error('Its changes don’t fit the document, so none was made.');
  return { message, edits };
}
