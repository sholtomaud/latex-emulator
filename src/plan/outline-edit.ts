/**
 * The plan as Markdown to edit (ADR 0088): its headings are the document's,
 * and the text under each is its note (ADR 0087). It is worked out from the
 * LaTeX, and saved as the edits that make the LaTeX say the same: sections
 * added, renamed, moved with their text, and removed. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import { replaceText } from '../changes/changes.ts';
import { tokenize } from '../latex/lexer/lexer.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { countWords, textOf } from '../submission/text.ts';
import { noteEdits, noteLatex, noteLines } from './notes.ts';
import type { PlanLine } from './notes.ts';
import {
  documentHeadings,
  endOfBody,
  headingLatex,
  headingNames,
  planRows,
  titleProblem,
} from './plan.ts';

/** A section without those in it: its heading and its own text. */
interface Section extends Range {
  heading: Range;
  /** Between its braces; null for a heading written without them. */
  titleAt: Range | null;
  title: string;
  level: number;
  note: string;
  noteLines: PlanLine[];
  /** How many of DIVIDERS come before it. */
  part: number;
  /** The index of the section it is in. */
  parent: number;
}

interface Entry {
  title: string;
  level: number;
  note: string;
}

/** What a section can't be moved across: it would change what it is. */
const DIVIDERS = new Set(
  (
    'appendix frontmatter mainmatter backmatter ' +
    'bibliographystyle bibliography printbibliography'
  ).split(' ')
);

const dividersOf = (source: string): number[] =>
  tokenize(source).flatMap(({ type, value, range }) =>
    type === 'command' &&
    (DIVIDERS.has(value) ||
      (value === 'begin' && source.startsWith('{thebibliography}', range.end)))
      ? [range.start]
      : []
  );

/** The braces that close with the heading's end. */
function titleRange(source: string, { start, end }: Range): Range | null {
  if (source[end - 1] !== '}') return null;
  let depth = 0;
  for (let i = start; i < end; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '[' && !depth) {
      const close = source.indexOf(']', i);
      if (close < 0) return null;
      i = close;
    } else if (source[i] === '{' && !depth++)
      return { start: i + 1, end: end - 1 };
  }
  return null;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function sectionsOf(source: string): Section[] {
  const placed = documentHeadings(source);
  const rows = planRows(source, []);
  const dividers = dividersOf(source);
  const out: Section[] = [];
  for (const [i, { node, heading }] of placed.entries()) {
    const next = placed[i + 1]?.node.start ?? source.length;
    const divider = dividers.find((d) => d >= heading.end) ?? source.length;
    const text = source.slice(
      node.start,
      Math.min(Math.max(node.end, heading.end), next, divider)
    );
    const lines = rows[i].noteLines!;
    const titleAt = titleRange(source, heading);
    out.push({
      start: node.start,
      end: Math.max(
        node.start + text.trimEnd().length,
        // One further on, past a comment of another kind.
        ...lines.map((l) => l.end)
      ),
      heading,
      titleAt,
      title: titleAt
        ? oneLine(source.slice(titleAt.start, titleAt.end))
        : node.title!,
      level: node.level!,
      note: rows[i].note!,
      noteLines: lines,
      part: dividers.filter((d) => d < node.start).length,
      parent: out.findLastIndex((s) => s.level < node.level!),
    });
  }
  return out;
}

/** In a note, a line that would read as a heading starts with a backslash. */
const HEADING_LIKE = /^(\s{0,3})(\\*#+(?:\s|$))/;
const ESCAPED = /^(\s{0,3})\\(\\*#+(?:\s|$))/;

export const planMarkdown = (source: string): string =>
  sectionsOf(source)
    .map(({ level, title, note }) => {
      const lines = note ? note.split('\n') : [];
      return [
        `${'#'.repeat(level)} ${title}`,
        ...lines.map((l) => l.replace(HEADING_LIKE, '$1\\$2')),
      ]
        .map((l) => `${l}\n`)
        .join('');
    })
    .join('\n');

/** The plan's sections, or what is wrong with it. */
function entriesOf(markdown: string, deepest: number): Entry[] | string {
  const entries: (Omit<Entry, 'note'> & { lines: string[] })[] = [];
  for (const line of markdown.split(/\r\n?|\n/)) {
    const m = /^\s{0,3}(#+)(?:\s+(.*))?$/.exec(line);
    if (m) {
      const title = oneLine(m[2] ?? '');
      if (!title) return 'A heading has no title yet.';
      const problem = titleProblem(title);
      if (problem) return `“${title}”: ${problem}`;
      if (m[1].length > deepest)
        return `“${title}” is too deep: headings go ${deepest} levels down here.`;
      entries.push({ title, level: m[1].length, lines: [] });
    } else if (entries.length)
      entries.at(-1)!.lines.push(line.replace(ESCAPED, '$1$2'));
    else if (line.trim())
      return 'Start with a heading, such as “# Introduction”: text goes under one.';
  }
  return entries.map(({ lines, ...e }) => ({
    ...e,
    note: noteLines(lines.join('\n')).join('\n').trim(),
  }));
}

/**
 * Which section each entry is, or -1 for a new one: the one with its title
 * (in the same section, where several have it), else the one of its level
 * that was in its place, renamed.
 */
function match(old: Section[], entries: Entry[]): number[] {
  const to = entries.map(() => -1);
  const taken = new Set<number>();
  const take = (i: number, k: number) => {
    to[i] = k;
    taken.add(k);
  };
  const same = (e: Entry, s: Section) =>
    s.title === e.title || s.title === headingLatex(e.title);
  for (const [i, e] of entries.entries()) {
    const all = [...old.keys()].filter((k) => !taken.has(k) && same(e, old[k]));
    const parent = entries.slice(0, i).findLast((x) => x.level < e.level);
    const near = all.find((k) => {
      const p = old[old[k].parent];
      return p && parent ? same(parent, p) : !p && !parent;
    });
    const k = near ?? all[0];
    if (k !== undefined) take(i, k);
  }
  for (let i = 0; i < entries.length; i++) {
    if (to[i] >= 0) continue;
    // A run of titles that aren't in the text, and the sections that were
    // there: after the one before it, or else before the one that follows.
    let end = i;
    while (end < entries.length && to[end] < 0) end++;
    const free = (k: number) => k >= 0 && k < old.length && !taken.has(k);
    const here: number[] = [];
    for (let k = i ? to[i - 1] + 1 : 0; free(k); k++) here.push(k);
    if (!here.length && end < entries.length)
      for (let k = to[end] - 1; free(k); k--) here.unshift(k);
    for (; i < end; i++) {
      const k = here.findIndex((x) => old[x].level === entries[i].level);
      if (k >= 0) take(i, here.splice(0, k + 1)[k]);
    }
  }
  return to;
}

/** The heaviest run of `items` whose sections are in order: what stays put. */
function staying(items: number[], weight: (k: number) => number): Set<number> {
  const best: { sum: number; from: number }[] = [];
  let top = -1;
  for (const [i, k] of items.entries()) {
    best[i] = { sum: weight(k), from: -1 };
    for (let j = 0; j < i; j++)
      if (items[j] < k && best[j].sum + weight(k) > best[i].sum)
        best[i] = { sum: best[j].sum + weight(k), from: j };
    if (top < 0 || best[i].sum > best[top].sum) top = i;
  }
  const out = new Set<number>();
  for (let i = top; i >= 0; i = best[i].from) out.add(items[i]);
  return out;
}

/** An edit, and the moved sections in its text: which, and how far in. */
interface Piece extends TextEdit {
  moved: { section: number; at: number }[];
}

export interface PlanEdits {
  edits: TextEdit[];
  /** What saving does, a line for each. */
  steps: string[];
  /** Text that moved, and where it starts afterwards. */
  moved: { from: Range; edits: TextEdit[]; to: number }[];
}

const named = (title: string) => `“${title}”`;
const count = (n: number) =>
  n === 1 ? 'the 1 word' : `the ${n.toLocaleString('en')} words`;

/**
 * What makes the document's plan read as `markdown`, or why it can't be.
 * `pending`: tracked changes, which moving their text would settle.
 */
export function outlineEdits(
  source: string,
  markdown: string,
  pending: Range[]
): PlanEdits | { problem: string } {
  const old = sectionsOf(source);
  const names = headingNames(source);
  const entries = entriesOf(markdown, names.length);
  if (typeof entries === 'string') return { problem: entries };
  const to = match(old, entries);

  const parts: number[] = [];
  for (const [i, k] of to.entries()) {
    const before = parts.at(-1) ?? old[0]?.part ?? 0;
    const part = k < 0 ? before : old[k].part;
    if (part < before)
      return {
        problem: `The plan can’t move ${named(entries[i].title)} across \\appendix or the bibliography: move it in the text.`,
      };
    parts.push(part);
  }

  const tracked = (k: number) =>
    pending.some((p) => p.start <= old[k].end && p.end >= old[k].start);
  const kept = staying(
    to.filter((k) => k >= 0),
    (k) => old[k].end - old[k].start + (tracked(k) ? source.length + 1 : 0)
  );
  const stuck = to.find((k) => k >= 0 && !kept.has(k) && tracked(k));
  if (stuck !== undefined)
    return {
      problem: `${named(old[stuck].title)} has tracked changes: accept or reject them before you move it.`,
    };

  const steps: string[] = [];
  /** The edits inside each section that stays in the plan. */
  const inside = new Map<number, TextEdit[]>();
  for (const [i, { title, level, note }] of entries.entries()) {
    const s = old[to[i]];
    if (!s) {
      steps.push(`Add ${named(title)}`);
      continue;
    }
    const edits: TextEdit[] = [];
    inside.set(to[i], edits);
    if (!kept.has(to[i]))
      steps.push(
        `Move ${named(s.title)} ${i ? `after ${named(entries[i - 1].title)}` : 'to the start'}`
      );
    if (level !== s.level) {
      const at = s.heading.start + 1;
      const name = /^[a-zA-Z]+/.exec(source.slice(at))![0];
      edits.push({ start: at, end: at + name.length, text: names[level - 1] });
      steps.push(`Make ${named(s.title)} a ${names[level - 1]}`);
    }
    if (title !== s.title && headingLatex(title) !== s.title) {
      if (!s.titleAt)
        return {
          problem: `The heading ${named(s.title)} has no braces round it: change it in the text.`,
        };
      edits.push({ ...s.titleAt, text: headingLatex(title) });
      steps.push(`Rename ${named(s.title)} to ${named(title)}`);
    }
    if (note !== s.note) {
      edits.push(...noteEdits(source, s.heading, s.noteLines, note));
      steps.push(`Change the note on ${named(title)}`);
    }
  }

  const pieces: Piece[] = [];
  const shifted = (k: number) =>
    inside.get(k)!.map((e) => ({
      ...e,
      start: e.start - old[k].start,
      end: e.end - old[k].start,
    }));
  const latex = (i: number): string => {
    const { title, level, note } = entries[i];
    const k = to[i];
    return k < 0
      ? `\\${names[level - 1]}{${headingLatex(title)}}${noteLatex(noteLines(note))}`
      : replaceText(source.slice(old[k].start, old[k].end), shifted(k));
  };
  /** New and moved ones, where they go: after the last that stays, if any. */
  let waiting: number[] = [];
  let last = -1;
  const put = (at: number, after: boolean) => {
    if (!waiting.length) return;
    const piece: Piece = { start: at, end: at, text: '', moved: [] };
    for (const i of waiting) {
      if (after) piece.text += '\n\n';
      if (to[i] >= 0)
        piece.moved.push({ section: to[i], at: piece.text.length });
      piece.text += latex(i);
      if (!after) piece.text += '\n\n';
    }
    pieces.push(piece);
    waiting = [];
  };
  const closePart = (part: number) => {
    if (!waiting.length) return;
    if (last >= 0) return put(old[last].end, true);
    const first = old.find((s) => s.part === part);
    if (first) return put(first.start, false);
    const { at, before } = endOfBody(source);
    put(at, !before);
  };
  for (const [i, k] of to.entries()) {
    if (i && parts[i] !== parts[i - 1]) {
      closePart(parts[i - 1]);
      last = -1;
    }
    if (!kept.has(k)) {
      waiting.push(i);
      continue;
    }
    if (last >= 0) put(old[last].end, true);
    else put(old[k].start, false);
    for (const e of inside.get(k)!) pieces.push({ ...e, moved: [] });
    last = k;
  }
  if (entries.length) closePart(parts.at(-1)!);

  for (const [k, s] of old.entries()) {
    if (kept.has(k)) continue;
    const space = /^\s*/.exec(source.slice(s.end))![0].length;
    pieces.push({ start: s.start, end: s.end + space, text: '', moved: [] });
    if (inside.has(k)) continue;
    const words = countWords(
      textOf(parse(source.slice(s.heading.end, s.end)).root.children)
    );
    steps.push(
      `Remove ${named(s.title)}${words ? ` and ${count(words)} in it` : ''}`
    );
  }

  // Those that touch become one, in the order they were made.
  pieces.sort((a, b) => a.start - b.start || a.end - b.end);
  const edits: Piece[] = [];
  for (const p of pieces) {
    const before = edits.at(-1);
    if (!before || before.end < p.start) {
      edits.push({ ...p });
      continue;
    }
    for (const m of p.moved)
      before.moved.push({ ...m, at: m.at + before.text.length });
    before.text += p.text;
    before.end = Math.max(before.end, p.end);
  }

  const moved: PlanEdits['moved'] = [];
  let delta = 0;
  for (const e of edits) {
    for (const { section, at } of e.moved)
      moved.push({
        from: { start: old[section].start, end: old[section].end },
        edits: shifted(section),
        to: e.start + delta + at,
      });
    delta += e.text.length - (e.end - e.start);
  }

  // Read back, it has to be the plan that was written.
  const plain = (e: Entry[]) =>
    JSON.stringify(
      e.map(({ title, level, note }) => [headingLatex(title), level, note])
    );
  const made = edits.map(({ start, end, text }) => ({ start, end, text }));
  if (plain(sectionsOf(replaceText(source, made))) !== plain(entries))
    return {
      problem:
        'The plan can’t make this change safely in this document: make it in the text.',
    };
  return { edits: made, steps, moved };
}
