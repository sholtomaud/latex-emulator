/**
 * The findings on the document as data (ADR 0053), so that a caller can
 * edit, look, and put right what it broke. Pure.
 */
import type { Diagnostic, Severity } from '../latex/diagnostics.ts';
import type { HElement } from '../render/hnode.ts';
import type { Layout } from './host.ts';
import { excerpt, revOf } from './outline.ts';
import { renderDiff } from './render-diff.ts';
import type { BlockChange } from './render-diff.ts';

export interface Finding {
  code: string;
  severity: Severity;
  message: string;
  line: number;
  start: number;
  end: number;
  /** The text it is about. */
  text: string;
  /** What the editor offers to do about it. */
  fixes?: string[];
}

export interface CheckResult {
  /** Of the whole source: the same while the document is. */
  rev: string;
  /** False: some findings hadn't come in; check again. */
  complete: boolean;
  counts: Record<Severity, number>;
  /** Worst first, then in the document's order. */
  findings: Finding[];
  /** Findings left out for length. */
  more: number;
  spelling: number;
  undefined_references: string[];
  undefined_citations: string[];
  /** Commands and environments the emulator doesn't typeset. */
  unsupported: string[];
  /** After an edit: what is different on the page. */
  rendered?: {
    changes: BlockChange[];
    more: number;
    before: Layout | null;
    after: Layout | null;
  };
  /** No pdflatex here: these are the emulator's own checks. */
  pdflatex: null;
}

const ORDER: Severity[] = ['error', 'warning', 'info', 'hint'];
const MAX_FINDINGS = 50;
const MAX_CHANGES = 20;

const unique = (xs: string[]) => [...new Set(xs)];

export function checkResult(o: {
  source: string;
  diagnostics: Diagnostic[];
  complete: boolean;
  /** List the spelling findings, not only how many there are. */
  spelling?: boolean;
  rendered?: {
    before: HElement;
    after: HElement;
    layoutBefore: Layout | null;
    layoutAfter: Layout | null;
  };
}): CheckResult {
  const { source, diagnostics } = o;
  const misspelt = diagnostics.filter((d) => d.source === 'spell');
  const listed = (
    o.spelling ? diagnostics : diagnostics.filter((d) => d.source !== 'spell')
  ).toSorted(
    (a, b) =>
      ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) ||
      a.range.start - b.range.start
  );
  /** What is quoted in, or is the subject of, these findings. */
  const named = (codes: string[], from: RegExp) =>
    unique(
      diagnostics
        .filter((d) => codes.includes(d.code))
        .map((d) => from.exec(d.message)?.[1] ?? '')
        .filter(Boolean)
    );
  const counts = { error: 0, warning: 0, info: 0, hint: 0 };
  for (const d of listed) counts[d.severity]++;
  const changes = o.rendered && renderDiff(o.rendered.before, o.rendered.after);
  return {
    rev: revOf(source),
    complete: o.complete,
    counts,
    findings: listed.slice(0, MAX_FINDINGS).map((d) => ({
      code: d.code,
      severity: d.severity,
      message: d.message,
      line: source.slice(0, d.range.start).split('\n').length,
      ...d.range,
      text: excerpt(source.slice(d.range.start, d.range.end)),
      ...(d.fixes?.length ? { fixes: d.fixes.map((f) => f.title) } : {}),
    })),
    more: Math.max(0, listed.length - MAX_FINDINGS),
    spelling: misspelt.length,
    undefined_references: named(
      ['ref/undefined-reference'],
      /^Reference "([^"]+)"/
    ),
    undefined_citations: named(
      ['ref/undefined-citation'],
      /^Citation "([^"]+)"/
    ),
    unsupported: named(
      ['syntax/unknown-command', 'syntax/unknown-environment'],
      /^(?:The )?(\S+)/
    ),
    ...(changes
      ? {
          rendered: {
            changes: changes.slice(0, MAX_CHANGES),
            more: Math.max(0, changes.length - MAX_CHANGES),
            before: o.rendered!.layoutBefore,
            after: o.rendered!.layoutAfter,
          },
        }
      : {}),
    pdflatex: null,
  };
}
