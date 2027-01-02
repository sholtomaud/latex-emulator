/**
 * Merging two texts that grew from the same one (ADR 0103). Edits in
 * different places are all kept. Where both sides changed the same words,
 * one wording goes in the text and the other is returned as a clash, so
 * nothing is lost and no conflict markers reach the document. Pure, and
 * the same on every device: nothing depends on a clock or on who merges.
 */
import { replaceText } from '../changes/changes.ts';
import type { TextEdit } from '../changes/changes.ts';
import { diffWords } from '../changes/diff.ts';

/** Passages more different than this are one edit. */
const MAX_DIFFERENCES = 2000;

/** Where `a` and `b` differ, by Myers' O(ND) method: quick for long, similar lists. */
export function diffLines(
  a: string[],
  b: string[]
): { a: [number, number]; b: [number, number] }[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < Math.min(a.length, b.length) - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  if (!n && !m) return [];
  const whole = [
    {
      a: [head, head + n] as [number, number],
      b: [head, head + m] as [number, number],
    },
  ];
  if (!n || !m) return whole;

  const max = Math.min(n + m, MAX_DIFFERENCES);
  const offset = max + 1;
  const furthest = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(furthest.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down =
        k === -d ||
        (k !== d && furthest[offset + k - 1] < furthest[offset + k + 1]);
      let x = down ? furthest[offset + k + 1] : furthest[offset + k - 1] + 1;
      while (
        x < n &&
        x - k < m &&
        x - k >= 0 &&
        a[head + x] === b[head + x - k]
      )
        x++;
      furthest[offset + k] = x;
      if (x >= n && x - k >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return whole;

  const hunks: typeof whole = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const row = trace[d];
    const at = (k: number) => row[k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const px = down ? at(k + 1) : at(k - 1);
    const py = px - (down ? k + 1 : k - 1);
    // The one step, then the run of equal lines after it.
    const [sx, sy] = down ? [px, py + 1] : [px + 1, py];
    const last = hunks.at(-1);
    if (last && last.a[0] === head + sx && last.b[0] === head + sy) {
      last.a[0] = head + px;
      last.b[0] = head + py;
    } else
      hunks.push({
        a: [head + px, head + sx],
        b: [head + py, head + sy],
      });
    x = px;
    y = py;
  }
  return hunks.reverse();
}

const linesOf = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/**
 * The edits that turn `a` into `b`, by lines and then (unless `unit` is
 * 'line') by the words in the lines that differ.
 */
export function textEdits(
  a: string,
  b: string,
  unit: 'word' | 'line' = 'word'
): TextEdit[] {
  if (a === b) return [];
  const la = linesOf(a);
  const lb = linesOf(b);
  const offsets = [0];
  for (const l of la) offsets.push(offsets.at(-1)! + l.length);
  return diffLines(la, lb).flatMap((h) => {
    const start = offsets[h.a[0]];
    const old = a.slice(start, offsets[h.a[1]]);
    const text = lb.slice(...h.b).join('');
    return unit === 'line' || !old || !text
      ? [{ start, end: start + old.length, text }]
      : diffWords(old, text).map((e) => ({
          start: start + e.start,
          end: start + e.end,
          text: e.text,
        }));
  });
}

/** Both sides changed the same words: what is in the text, and what isn't. */
export interface Clash {
  /** In the merged text. */
  start: number;
  end: number;
  /** The other side's wording. */
  other: string;
  /** Whose wording is in the text. */
  kept: 'a' | 'b';
}

export interface TextMerge {
  text: string;
  clashes: Clash[];
  /** The edits that turn each side into the merged text. */
  fromA: TextEdit[];
  fromB: TextEdit[];
}

/** The edit's length in the text it makes, less the length it replaces. */
const growth = (e: TextEdit) => e.text.length - (e.end - e.start);

/** An edit without the text that stays the same at its ends. */
function trimmed(start: number, old: string, text: string): TextEdit[] {
  if (old === text) return [];
  const max = Math.min(old.length, text.length);
  let head = 0;
  while (head < max && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < max - head && old.at(-1 - tail) === text.at(-1 - tail)) tail++;
  return [
    {
      start: start + head,
      end: start + old.length - tail,
      text: text.slice(head, text.length - tail),
    },
  ];
}

const overlap = (e: TextEdit, start: number, end: number) =>
  e.start < end && e.end > start;

/**
 * `a` and `b` merged, both having grown from `base`. Without a base (the
 * two were never together), what they share stands in for it, and every
 * difference between them is a clash.
 */
export function mergeText(
  base: string | null,
  a: string,
  b: string,
  unit: 'word' | 'line' = 'word'
): TextMerge {
  const common =
    base ??
    replaceText(
      a,
      textEdits(a, b, 'line').map((e) => ({ ...e, text: '' }))
    );
  const ea = textEdits(common, a, unit);
  const eb = textEdits(common, b, unit);
  const fromA: TextEdit[] = [];
  const fromB: TextEdit[] = [];
  const clashes: Clash[] = [];
  let text = '';
  let at = 0;
  let [i, j] = [0, 0];
  let [da, db] = [0, 0];
  while (i < ea.length || j < eb.length) {
    // The next passage either side changed, and every edit that reaches it.
    const first =
      j >= eb.length ||
      (i < ea.length &&
        (ea[i].start < eb[j].start ||
          (ea[i].start === eb[j].start && ea[i].end <= eb[j].end)))
        ? ea[i]
        : eb[j];
    const { start } = first;
    let { end } = first;
    const [i0, j0] = [i, j];
    for (;;) {
      const joins = (e: TextEdit | undefined) =>
        e !== undefined &&
        (overlap(e, start, end) ||
          e === first ||
          (e.start === start && e.end === end));
      if (joins(ea[i])) end = Math.max(end, ea[i++].end);
      else if (joins(eb[j])) end = Math.max(end, eb[j++].end);
      else break;
    }
    const was = common.slice(start, end);
    const side = (edits: TextEdit[]) =>
      replaceText(
        was,
        edits.map((e) => ({ ...e, start: e.start - start, end: e.end - start }))
      );
    const mine = ea.slice(i0, i);
    const theirs = eb.slice(j0, j);
    const ta = side(mine);
    const tb = side(theirs);
    text += common.slice(at, start);
    let out: string;
    if (!theirs.length || ta === tb) out = ta;
    else if (!mine.length) out = tb;
    else if (was === '' && base !== null) out = ta + tb;
    else {
      // Wording beats a deletion, which would hide it.
      const kept = ta || !tb ? 'a' : 'b';
      out = kept === 'a' ? ta : tb;
      clashes.push({
        start: text.length,
        end: text.length + out.length,
        other: kept === 'a' ? tb : ta,
        kept,
      });
    }
    fromA.push(...trimmed(start + da, ta, out));
    fromB.push(...trimmed(start + db, tb, out));
    for (const e of mine) da += growth(e);
    for (const e of theirs) db += growth(e);
    text += out;
    at = end;
  }
  return { text: text + common.slice(at), clashes, fromA, fromB };
}
