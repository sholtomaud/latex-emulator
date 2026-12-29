/**
 * The correction loop (ADR 0050): apply the rules' own fixes, analyse the
 * result again, and keep only the fixes that leave no new problem behind.
 * A model's edits go through the same comparison (`introduced`). Pure; it
 * runs in the language worker, since each step is a full analysis.
 */
import type { Diagnostic, TextEdit } from '../latex/diagnostics.ts';

/** An edit in the first text's offsets, as the editor takes them. */
export interface FlatEdit {
  start: number;
  end: number;
  text: string;
}

export interface Repair {
  /** They don't overlap, and are in order. */
  edits: FlatEdit[];
  /** Findings that are gone. */
  fixed: number;
  /** Fixes left out, because each would have caused another problem. */
  refused: number;
}

type Analyse = (source: string) => Diagnostic[];

/** Fixing one thing can uncover another, but not for ever. */
const MAX_ROUNDS = 5;

export function applyTextEdits(source: string, edits: TextEdit[]): string {
  let out = source;
  for (const e of [...edits].sort((a, b) => b.range.start - a.range.start))
    out = out.slice(0, e.range.start) + e.text + out.slice(e.range.end);
  return out;
}

/**
 * The findings in `after` that an edit brought: for every rule that reports
 * more than it did, those about text it didn't report before.
 */
export function introduced(
  before: Diagnostic[],
  source: string,
  after: Diagnostic[],
  edited: string
): Diagnostic[] {
  const count = (list: Diagnostic[], code: string) =>
    list.filter((d) => d.code === code).length;
  const id = (d: Diagnostic, text: string) =>
    `${d.code} ${text.slice(d.range.start, d.range.end)}`;
  const known = new Map<string, number>();
  for (const d of before) {
    const k = id(d, source);
    known.set(k, (known.get(k) ?? 0) + 1);
  }
  const worse = new Set(
    [...new Set(after.map((d) => d.code))].filter(
      (code) => count(after, code) > count(before, code)
    )
  );
  return after.filter((d) => {
    if (!worse.has(d.code)) return false;
    const k = id(d, edited);
    const left = known.get(k) ?? 0;
    known.set(k, left - 1);
    return left <= 0;
  });
}

/** A rule's fix is certain when it is the only one; spelling and syntax fixes guess. */
export const isCertain = (d: Diagnostic): boolean =>
  d.source === 'lint' &&
  d.fixes?.length === 1 &&
  // The language worker, which checks the fixes, runs no extension (ADR 0069).
  !d.code.startsWith('extension/');

/** What edits made one after another come to, in the first text's offsets. */
class Trail {
  private pieces: ({ from: number; to: number } | { text: string })[];
  private source: string;

  constructor(source: string) {
    this.source = source;
    this.pieces = [{ from: 0, to: source.length }];
  }

  apply(edits: TextEdit[]) {
    for (const e of [...edits].sort((a, b) => b.range.start - a.range.start))
      this.pieces = [
        ...this.cut(0, e.range.start),
        { text: e.text },
        ...this.cut(e.range.end, Infinity),
      ];
  }

  /** The pieces that make up [start, end) of the text now. */
  private cut(start: number, end: number) {
    const out: typeof this.pieces = [];
    let at = 0;
    for (const p of this.pieces) {
      const length = 'text' in p ? p.text.length : p.to - p.from;
      const s = Math.max(0, start - at);
      const e = Math.min(length, end - at);
      if (s < e)
        out.push(
          'text' in p
            ? { text: p.text.slice(s, e) }
            : { from: p.from + s, to: p.from + e }
        );
      at += length;
    }
    return out;
  }

  edits(): FlatEdit[] {
    const out: FlatEdit[] = [];
    let start = 0;
    let text = '';
    const gap = (end: number) => {
      if (this.source.slice(start, end) !== text)
        out.push({ start, end, text });
      text = '';
    };
    for (const p of this.pieces)
      if ('text' in p) text += p.text;
      else {
        gap(p.from);
        start = p.to;
      }
    gap(this.source.length);
    return out;
  }
}

export function repair(source: string, analyse: Analyse): Repair {
  const trail = new Trail(source);
  const refused = new Set<string>();
  let text = source;
  let now = analyse(text);
  const found = now.length;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const fixes = candidates(now, text).filter((f) => !refused.has(f.id));
    if (!fixes.length) break;
    const accepted: TextEdit[] = [];
    let best = now;
    let bestText = text;
    /** Take them all if that is good, else look for the bad ones by halves. */
    const settle = (list: typeof fixes) => {
      const edited = applyTextEdits(text, [
        ...accepted,
        ...list.flatMap((f) => f.edits),
      ]);
      const after = analyse(edited);
      if (
        after.length < best.length &&
        !introduced(best, bestText, after, edited).length
      ) {
        accepted.push(...list.flatMap((f) => f.edits));
        best = after;
        bestText = edited;
      } else if (list.length === 1) refused.add(list[0].id);
      else {
        const half = Math.ceil(list.length / 2);
        settle(list.slice(0, half));
        settle(list.slice(half));
      }
    };
    settle(fixes);
    if (!accepted.length) break;
    trail.apply(accepted);
    text = bestText;
    now = best;
  }
  return {
    edits: trail.edits(),
    fixed: found - now.length,
    refused: refused.size,
  };
}

/** The certain fixes that can be made together: each once, none overlapping. */
function candidates(diagnostics: Diagnostic[], text: string) {
  const out: { id: string; edits: TextEdit[] }[] = [];
  const taken: TextEdit[] = [];
  for (const d of diagnostics.filter(isCertain)) {
    const { edits } = d.fixes![0];
    if (
      !edits.length ||
      edits.some((e) =>
        taken.some(
          (t) =>
            (e.range.start < t.range.end && t.range.start < e.range.end) ||
            e.range.start === t.range.start
        )
      )
    )
      continue;
    taken.push(...edits);
    out.push({
      id: JSON.stringify([
        d.code,
        text.slice(d.range.start, d.range.end),
        edits.map((e) => e.text),
      ]),
      edits,
    });
  }
  return out;
}
