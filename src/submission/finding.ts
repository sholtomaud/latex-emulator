import type { Range } from '../latex/source.ts';

export type Severity = 'error' | 'warning' | 'info';

/** Something a venue would refuse ('error'), query ('warning') or mention. */
export interface Finding {
  severity: Severity;
  code: string;
  message: string;
  /** Where in the source, when it is about a place in it. */
  range?: Range;
  /** Text the app can add to put it right. */
  fix?: { title: string; edit: { start: number; end: number; text: string } };
}

const ORDER = { error: 0, warning: 1, info: 2 };

/** What must be fixed first, then what to check, then notes. */
export const bySeverity = (findings: Finding[]): Finding[] =>
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);

export const number = (n: number) => n.toLocaleString('en-US');

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The report's one-line verdict. */
export function summary(findings: readonly Finding[], venue = 'arXiv'): string {
  const of = (s: Severity) => findings.filter((f) => f.severity === s).length;
  const errors = of('error');
  const warnings = of('warning');
  const things = count(warnings, 'thing', 'things');
  if (errors)
    return `${count(errors, 'problem', 'problems')} to fix before you submit${warnings ? `, and ${things} to check` : ''}.`;
  if (warnings) return `No blocking problems. ${things} to check first.`;
  return `Ready for ${venue}: no problems found.`;
}

/** "2 to fix, 1 to check, 3 notes". */
export function counts(findings: readonly Finding[]): string {
  const of = (s: Severity) => findings.filter((f) => f.severity === s).length;
  return `${of('error')} to fix, ${of('warning')} to check, ${count(of('info'), 'note', 'notes')}`;
}
