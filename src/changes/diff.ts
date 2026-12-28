/**
 * What changed between two texts, by whole words (ADR 0035), so a
 * rewritten sentence shows the words that differ and not all of it. Pure.
 */
import type { TextEdit } from './changes.ts';

/** A LaTeX command, a word, a run of spaces, or one other character. */
const TOKEN = /\\[a-zA-Z]+|[\p{L}\p{N}]+|\s+|./gsu;

/** Longest table of word pairs to compare; a longer rewrite is one hunk. */
const MAX_CELLS = 4_000_000;
/** With less than this share of its words kept, a rewrite is one hunk. */
const MIN_KEPT = 0.3;

const isSpace = (s: string) => /^\s+$/.test(s);

/** Where two lists differ: `a[from, to)` became `b[from, to)`. */
export interface Hunk {
  a: [number, number];
  b: [number, number];
}

/**
 * Where `a` and `b` differ, in order, from their longest common
 * subsequence. Hunks with only a blank item between them are joined: one
 * change reads better than two. Null when the lists are too long to compare.
 */
export function diffLists(
  a: string[],
  b: string[],
  blank: (item: string) => boolean = () => false
): Hunk[] | null {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  if (!x.length && !y.length) return [];
  if (!x.length || !y.length)
    return [{ a: [head, head + x.length], b: [head, head + y.length] }];
  if (x.length * y.length > MAX_CELLS) return null;

  // Longest common subsequence: lcs[i][j] for x from i and y from j.
  const w = y.length + 1;
  const lcs = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      lcs[i * w + j] =
        x[i] === y[j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);

  const hunks: Hunk[] = [];
  let [i, j] = [0, 0];
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      i++;
      j++;
      continue;
    }
    const last = hunks.at(-1);
    const gap = last ? i + head - last.a[1] : 0;
    let hunk: Hunk;
    if (last && (gap === 0 || (gap === 1 && blank(x[i - 1])))) hunk = last;
    else {
      hunk = { a: [head + i, head + i], b: [head + j, head + j] };
      hunks.push(hunk);
    }
    if (
      j >= y.length ||
      (i < x.length && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])
    )
      i++;
    else j++;
    hunk.a[1] = head + i;
    hunk.b[1] = head + j;
  }
  return hunks;
}

/** Too little stayed the same to show what changed word by word. */
export function mostlyRewritten(
  a: string[],
  b: string[],
  hunks: Hunk[],
  blank: (item: string) => boolean
): boolean {
  const count = (items: string[]) => items.filter((t) => !blank(t)).length;
  const gone = hunks.reduce((n, h) => n + count(a.slice(...h.a)), 0);
  const total = Math.max(count(a), count(b));
  return hunks.length > 1 && count(a) - gone < MIN_KEPT * total;
}

/** Edits, in the old text's offsets and in order, that make `next`. */
export function diffWords(old: string, next: string): TextEdit[] {
  if (old === next) return [];
  const a = old.match(TOKEN) ?? [];
  const b = next.match(TOKEN) ?? [];
  let hunks = diffLists(a, b, isSpace);
  if (!hunks || mostlyRewritten(a, b, hunks, isSpace)) hunks = [span(a, b)];
  const at = [0];
  for (const t of a) at.push(at.at(-1)! + t.length);
  return hunks.map((h) => ({
    start: at[h.a[0]],
    end: at[h.a[1]],
    text: b.slice(...h.b).join(''),
  }));
}

/** Everything between the parts both start and end with, as one hunk. */
function span(a: string[], b: string[]): Hunk {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < Math.min(a.length, b.length) - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  return { a: [head, a.length - tail], b: [head, b.length - tail] };
}
