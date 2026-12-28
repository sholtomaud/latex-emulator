/**
 * How ready each part of the document is (ADR 0050). Every checker's
 * findings, whatever they come from, become one shape here: the rules' and
 * the spelling's diagnostics, open comment threads (the author's, the
 * reviewer's, the citation checker's, the model checks'), and changes
 * waiting to be accepted. Pure.
 */
import type { Diagnostic, DiagnosticFix } from '../latex/diagnostics.ts';
import type { Section } from '../latex/sections.ts';
import type { Range } from '../latex/source.ts';
import type { Thread } from '../comments/threads.ts';
import { groupChanges } from '../changes/changes.ts';
import type { Change } from '../changes/changes.ts';

export interface Finding {
  kind: 'error' | 'warning' | 'comment' | 'change' | 'suggestion';
  /** The rule's code; '' for comments and changes. */
  code: string;
  range: Range;
  /** The text it is about, as written. */
  evidence: string;
  message: string;
  /** Offered when there is exactly one. */
  fix?: DiagnosticFix;
}

export type Light = 'ready' | 'nearly' | 'not-ready';

export interface SectionReadiness {
  title: string;
  light: Light;
  findings: Finding[];
}

export const LIGHT_LABELS: Record<Light, string> = {
  ready: 'Ready',
  nearly: 'Nearly ready',
  'not-ready': 'Not ready',
};

const KINDS = ['error', 'warning', 'comment', 'change', 'suggestion'] as const;

function kindOf(d: Diagnostic): Finding['kind'] {
  return d.severity === 'error' || d.severity === 'warning'
    ? d.severity
    : 'suggestion';
}

/** An error stops a section; anything else but a suggestion holds it back. */
function lightOf(findings: Finding[]): Light {
  if (findings.some((f) => f.kind === 'error')) return 'not-ready';
  return findings.some((f) => f.kind !== 'suggestion') ? 'nearly' : 'ready';
}

export interface ReadinessInput {
  source: string;
  sections: Section[];
  diagnostics: Diagnostic[];
  threads: Thread[];
  changes: Change[];
}

export function readiness(input: ReadinessInput): SectionReadiness[] {
  const { source, sections } = input;
  const found: Finding[] = [
    ...input.diagnostics.map((d): Finding => ({
      kind: kindOf(d),
      code: d.code,
      range: d.range,
      evidence: source.slice(d.range.start, d.range.end),
      message: d.message,
      ...(d.fixes?.length === 1 ? { fix: d.fixes[0] } : {}),
    })),
    ...input.threads
      .filter((t) => t.status === 'open' && t.anchor.end > t.anchor.start)
      .map((t): Finding => ({
        kind: 'comment',
        code: '',
        range: { start: t.anchor.start, end: t.anchor.end },
        evidence: t.anchor.quote,
        message: t.messages[0].text,
      })),
    ...groupChanges(input.changes).map((g): Finding => {
      const [first, last] = [g.changes[0], g.changes.at(-1)!];
      return {
        kind: 'change',
        code: '',
        range: { start: first.start, end: last.end },
        evidence: source.slice(first.start, last.end) || first.old,
        message: g.note ?? 'A tracked change to accept or reject.',
      };
    }),
  ];
  const parts = sections.map((s) => ({
    title: s.title,
    findings: [] as Finding[],
  }));
  for (const f of found) {
    const i = sections.findLastIndex((s) => s.range.start <= f.range.start);
    parts[Math.max(0, i)]?.findings.push(f);
  }
  return parts.map(({ title, findings }) => ({
    title,
    light: lightOf(findings),
    findings: findings.sort(
      (a, b) =>
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
        a.range.start - b.range.start
    ),
  }));
}

/** “1 error, 2 comments”, or “Nothing found”. */
export function countFindings(findings: Finding[]): string {
  return (
    KINDS.map((kind) => {
      const n = findings.filter((f) => f.kind === kind).length;
      return n && `${n} ${kind}${n === 1 ? '' : 's'}`;
    })
      .filter(Boolean)
      .join(', ') || 'Nothing found'
  );
}
