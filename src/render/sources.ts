/**
 * Which source each piece of the page came from (ADR 0043). With the
 * renderer's `sources` option, text carries runs mapping it to the source,
 * and what is drawn as a whole (a formula, a figure, a citation) carries
 * its command's range. Offsets are UTF-16, as everywhere. Pure.
 */
import type { Range } from '../latex/source.ts';
import type { HChild, HElement } from './hnode.ts';
import { typesetText } from './typeset-text.ts';
import type { TextOptions } from './typeset-text.ts';

/**
 * `length` characters of a text, from `at`, that came from `start`–`end` of
 * the source: character for character when the lengths are the same, and as
 * a whole otherwise ("—" from "---").
 */
export interface Run extends Range {
  at: number;
  length: number;
}

/** The tag of text that carries its runs: drawn as a plain text node. */
export const TEXT = '#text';

export const mappedText = (text: string, runs: Run[]): HElement => ({
  tag: TEXT,
  attrs: {},
  children: [text],
  runs,
});

const exact = (r: Run) => r.end - r.start === r.length;

/** The text of a string or a mapped text; null for an element. */
export const textOf = (c: HChild): string | null =>
  typeof c === 'string' ? c : c.tag === TEXT ? (c.children[0] as string) : null;

const runsOf = (c: HChild): Run[] =>
  typeof c === 'string' ? [] : (c.runs ?? []);

/** Two texts as one, plain when neither is mapped. */
export function joinText(a: HChild, b: HChild): HChild {
  const [x, y] = [textOf(a)!, textOf(b)!];
  if (typeof a === 'string' && typeof b === 'string') return x + y;
  return mappedText(x + y, [
    ...runsOf(a),
    ...runsOf(b).map((r) => ({ ...r, at: r.at + x.length })),
  ]);
}

/** The runs of the text from `from` to `to`, counted from `from`. */
function cutRuns(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const a = Math.max(r.at, from);
    const b = Math.min(r.at + r.length, to);
    if (a >= b) continue;
    out.push({
      at: a - from,
      length: b - a,
      ...(exact(r)
        ? { start: r.start + a - r.at, end: r.start + b - r.at }
        : { start: r.start, end: r.end }),
    });
  }
  return out;
}

/** `text.replace(pattern, to)` for a string or a mapped text. */
export function replaceIn(c: HChild, pattern: RegExp, to: string): HChild {
  const text = textOf(c)!;
  const out = text.replace(pattern, to);
  if (out === text) return c;
  if (typeof c === 'string') return out;
  let result: HChild = '';
  const piece = (from: number, end: number) =>
    mappedText(text.slice(from, end), cutRuns(runsOf(c), from, end));
  let at = 0;
  for (const m of text.matchAll(new RegExp(pattern.source, 'g'))) {
    result = joinText(result, piece(at, m.index));
    at = m.index + m[0].length;
    if (!to) continue;
    // What replaces them came from all of them.
    const runs = cutRuns(runsOf(c), m.index, at);
    result = joinText(
      result,
      mappedText(
        to,
        runs.length
          ? [
              {
                at: 0,
                length: to.length,
                start: Math.min(...runs.map((r) => r.start)),
                end: Math.max(...runs.map((r) => r.end)),
              },
            ]
          : []
      )
    );
  }
  return joinText(result, piece(at, text.length));
}

/** typesetText() of the source text at `start`, with its runs. */
export function typesetSource(
  value: string,
  start: number,
  options: TextOptions = {}
): { text: string; runs: Run[] } {
  const runs: Run[] = [];
  let text = '';
  // Only these characters form ligatures, and only with each other.
  for (const [part] of value.matchAll(/[-`'?!]+|[^-`'?!]+/g)) {
    const set = typesetText(part, options);
    const last = runs.at(-1);
    const from = last?.end ?? start;
    if (last && exact(last) && set.length === part.length) {
      last.length += set.length;
      last.end += part.length;
    } else
      runs.push({
        at: text.length,
        length: set.length,
        start: from,
        end: from + part.length,
      });
    text += set;
  }
  return { text, runs };
}

/** Something under `node` has a source. */
export function hasSource(node: HChild): boolean {
  if (typeof node === 'string') return false;
  return !!node.range || !!node.runs?.length || node.children.some(hasSource);
}

/** What `range` drew: anything in it without a source of its own is given it. */
export function claim(nodes: HChild[], range: Range): HChild[] {
  if (range.end <= range.start) return nodes;
  return nodes.map((n) => {
    const text = textOf(n);
    if (text !== null)
      return !text || hasSource(n)
        ? n
        : mappedText(text, [{ at: 0, length: text.length, ...range }]);
    const el = n as HElement;
    return el.tag === 'br' || hasSource(el)
      ? el
      : { ...el, range: { start: range.start, end: range.end } };
  });
}

/** The parts of a text (from, to) that came from `start`–`end`. */
export function textRanges(
  runs: Run[],
  start: number,
  end: number
): [number, number][] {
  const out: [number, number][] = [];
  for (const r of runs) {
    const a = Math.max(start, r.start);
    const b = Math.min(end, r.end);
    if (a >= b) continue;
    const from = exact(r) ? r.at + a - r.start : r.at;
    const to = exact(r) ? r.at + b - r.start : r.at + r.length;
    const last = out.at(-1);
    if (last && last[1] === from) last[1] = to;
    else out.push([from, to]);
  }
  return out;
}

/** Where in the source the text's character `at` came from. */
export function sourceAt(runs: Run[], at: number): number | null {
  let before: number | null = null;
  for (const r of runs) {
    if (at < r.at) break;
    if (at < r.at + r.length) return exact(r) ? r.start + at - r.at : r.start;
    before = r.end;
  }
  return before ?? runs[0]?.start ?? null;
}

/**
 * Which of `spans` shows the place `at`: the smallest one it is in, or else
 * the one that ends last before it, or else the first in the source.
 */
export function spanIn(spans: Range[], at: number): number | null {
  let best: number | null = null;
  const rank = (s: Range): [number, number] =>
    s.start <= at && at <= s.end
      ? [0, s.end - s.start]
      : s.end < at
        ? [1, at - s.end]
        : [2, s.start - at];
  let bestRank: [number, number] = [3, 0];
  spans.forEach((s, i) => {
    const r = rank(s);
    if (r[0] < bestRank[0] || (r[0] === bestRank[0] && r[1] < bestRank[1])) {
      best = i;
      bestRank = r;
    }
  });
  return best;
}
