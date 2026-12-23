/**
 * What changed between two texts, by whole words (ADR 0033), so a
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
const words = (tokens: string[]) => tokens.filter((t) => !isSpace(t)).length;

/** Edits, in the old text's offsets and in order, that make `next`. */
export function diffWords(old: string, next: string): TextEdit[] {
  if (old === next) return [];
  const a = old.match(TOKEN) ?? [];
  const b = next.match(TOKEN) ?? [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const from = a.slice(0, head).join('').length;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const whole = [
    { start: from, end: from + x.join('').length, text: y.join('') },
  ];
  if (!x.length || !y.length || x.length * y.length > MAX_CELLS) return whole;

  // Longest common subsequence: lcs[i][j] for x from i and y from j.
  const w = y.length + 1;
  const lcs = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      lcs[i * w + j] =
        x[i] === y[j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);

  const hunks: TextEdit[] = [];
  let kept = head + tail;
  let at = from;
  let [i, j] = [0, 0];
  let gap = '';
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      if (!isSpace(x[i])) kept++;
      gap += x[i];
      at += x[i].length;
      i++;
      j++;
      continue;
    }
    // Only a space since the last hunk: one change reads better than two.
    const last = hunks.at(-1);
    let hunk: TextEdit;
    if (last && (gap === '' || isSpace(gap))) {
      last.end += gap.length;
      last.text += gap;
      hunk = last;
    } else {
      hunk = { start: at, end: at, text: '' };
      hunks.push(hunk);
    }
    gap = '';
    if (
      j >= y.length ||
      (i < x.length && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])
    ) {
      at += x[i].length;
      hunk.end = at;
      i++;
    } else {
      hunk.text += y[j];
      j++;
    }
  }
  const total = Math.max(words(a), words(b));
  return hunks.length > 1 && kept < MIN_KEPT * total ? whole : hunks;
}
