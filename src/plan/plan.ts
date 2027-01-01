/**
 * The article's plan (ADR 0084), worked out from the document and its
 * comments, never stored: the sections that exist, and in their places
 * those the assistant suggests, each kept as a comment on the heading it
 * would follow or be in. Pure.
 */
import { buildOutline } from '../commands/outline.ts';
import type { OutlineNode } from '../commands/outline.ts';
import { isSuggestedSection } from '../comments/threads.ts';
import type { PlannedSection, Thread } from '../comments/threads.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { countWords, textOf } from '../submission/text.ts';
import { afterMarked, todoComments } from './marked-comments.ts';
import type { Todo } from './marked-comments.ts';
import { planLines } from './notes.ts';
import type { PlanLine } from './notes.ts';

export type Suggested = Thread & { section: PlannedSection };

export interface PlanRow {
  level: number;
  title: string;
  /** A suggestion: its thread. The rest is for sections that exist. */
  thread?: Suggested;
  /** Its id in the outline, which edits elsewhere don't change. */
  id?: string;
  number?: string;
  words?: number;
  /** Only its heading is there. */
  empty?: boolean;
  /** The heading itself, `\section{…}`. */
  heading?: Range;
  /** Open comments on the heading, and those in the text under it. */
  comments?: Thread[];
  others?: Thread[];
  /** `% TODO` comments in its own text (ADR 0086). */
  todos?: Todo[];
  /** The author's note on it, and the comments that hold it (ADR 0087). */
  note?: string;
  noteLines?: PlanLine[];
}

/** A section of the document, in a flat list, with where it ends. */
interface Placed {
  node: OutlineNode;
  heading: Range;
}

export const BEGIN = '\\begin{document}';

/** `\section[short]{Title}`: up to the brace that closes its title. */
function headingRange(source: string, node: OutlineNode): Range {
  let i = node.start + 1;
  while (/[a-zA-Z*\s]/.test(source[i] ?? '')) i++;
  if (source[i] === '[') i = source.indexOf(']', i) + 1;
  let depth = 0;
  for (; i < node.end; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0)
      return { start: node.start, end: i + 1 };
  }
  return { start: node.start, end: node.end };
}

export function documentHeadings(source: string): Placed[] {
  const out: Placed[] = [];
  const walk = (nodes: OutlineNode[]) => {
    for (const node of nodes) {
      if (node.kind !== 'section') continue;
      const end = afterMarked(source, node.end);
      out.push({
        node: { ...node, end },
        heading: headingRange(source, node),
      });
      walk(node.children ?? []);
    }
  };
  walk(buildOutline(source).nodes);
  return out;
}

const covers = (r: Range, at: number) => r.start <= at && at < r.end;

/** The open suggestion it follows or is in, if that is still open. */
const previous = (threads: Thread[], t: Suggested) =>
  threads.filter(isSuggestedSection).find((x) => x.id === t.section.after);

/** The suggested section it is in, which has to be there first. */
export function suggestedParent(
  threads: Thread[],
  t: Suggested
): Suggested | null {
  const seen = new Set<string>();
  let at = previous(threads, t);
  while (at && !seen.has(at.id)) {
    if (at.section.level < t.section.level) return at;
    seen.add(at.id);
    at = previous(threads, at);
  }
  return null;
}

/** The suggestion whose heading in the document gives this one its place. */
function root(threads: Thread[], t: Suggested): Suggested {
  const seen = new Set<string>();
  let at = t;
  for (;;) {
    seen.add(at.id);
    const before = previous(threads, at);
    if (!before || seen.has(before.id)) return at;
    at = before;
  }
}

/** The heading it goes after or in; 'start'; or null when that is gone. */
function anchorOf(
  sections: Placed[],
  { anchor }: Thread
): Placed | 'start' | null {
  if (anchor.end <= anchor.start) return null;
  const on = sections.find((s) => covers(s.heading, anchor.start));
  if (on) return on;
  return anchor.quote.startsWith(BEGIN) ? 'start' : null;
}

/**
 * Where a new section of this level goes: first in the section it is on when
 * it is deeper than that one, else after the section of its own level there.
 */
function slot(
  sections: Placed[],
  on: Placed,
  level: number
): { in: Placed } | { after: Placed } {
  if (level > on.node.level!) return { in: on };
  const around = sections.findLast(
    (s) =>
      s.node.level! <= level &&
      s.node.start <= on.node.start &&
      on.node.end <= s.node.end
  );
  return { after: around ?? on };
}

function wordsIn(source: string, { node, heading }: Placed): number {
  const { root: tree } = parse(source.slice(heading.end, node.end));
  return countWords(textOf(tree.children));
}

/** TODOs in no section: before the first heading, or with none at all. */
export function looseTodos(source: string): Todo[] {
  const first = documentHeadings(source)[0]?.node.start ?? source.length;
  return todoComments(source).filter((t) => t.start < first);
}

export function planRows(source: string, threads: Thread[]): PlanRow[] {
  const sections = documentHeadings(source);
  const open = threads.filter(
    (t) => t.status === 'open' && t.anchor.end > t.anchor.start
  );
  const rows: PlanRow[] = sections.map((s) => ({
    id: s.node.id,
    level: s.node.level!,
    title: s.node.title ?? '',
    ...(s.node.number ? { number: s.node.number } : {}),
    words: wordsIn(source, s),
    empty: !source
      .slice(s.heading.end, s.node.end)
      .replace(/\\label\s*\{[^}]*\}|(?<!\\)%[^\n]*/g, '')
      .trim(),
    heading: s.heading,
    comments: [],
    others: [],
    todos: [],
    noteLines: [],
  }));
  /** The section whose own text it is in; none before the first. */
  const rowAt = ({ start }: Range): PlanRow | undefined =>
    rows[sections.findLastIndex((s) => s.node.start <= start)];
  for (const t of todoComments(source)) rowAt(t)?.todos!.push(t);
  for (const l of planLines(source)) rowAt(l)?.noteLines!.push(l);
  for (const r of rows)
    r.note = r
      .noteLines!.map((l) => l.text)
      .join('\n')
      .trim();
  for (const t of open) {
    if (isSuggestedSection(t)) continue;
    // The innermost section it is in: the last one that starts before it.
    const i = sections.findLastIndex((s) => covers(s.node, t.anchor.start));
    if (i < 0) continue;
    const onHeading = covers(sections[i].heading, t.anchor.start);
    (onHeading ? rows[i].comments! : rows[i].others!).push(t);
  }

  const placed = new Set<string>();
  const place = (t: Suggested) => {
    if (placed.has(t.id)) return;
    placed.add(t.id);
    const { title, level } = t.section;
    const before = previous(threads, t);
    if (before) place(before);
    let at = before ? rows.findIndex((r) => r.thread?.id === before.id) + 1 : 0;
    if (!at) {
      const on = anchorOf(sections, t);
      if (on === null) at = rows.length;
      else if (on !== 'start') {
        const to = slot(sections, on, level);
        at =
          'in' in to
            ? sections.indexOf(to.in)
            : sections.findLastIndex((s) =>
                covers(to.after.node, s.heading.start)
              );
        at = rows.findIndex((r) => r.heading === sections[at].heading) + 1;
      }
    }
    // After those suggested earlier for the same place.
    while (rows[at]?.thread && rows[at].level >= level) at++;
    rows.splice(at, 0, { level, title, thread: t });
  };
  threads.filter(isSuggestedSection).forEach(place);
  return rows;
}

/** A title from a model, as LaTeX: `&`, `%` and `#` are escaped if bare. */
export const headingLatex = (title: string) =>
  title.trim().replace(/(?<!\\)[&%#]/g, '\\$&');

/** Why a title can't be a heading, or null. */
export function titleProblem(title: string): string | null {
  if (!title.trim()) return 'The title is empty.';
  if (/[\n\r]/.test(title)) return 'The title must be one line.';
  let depth = 0;
  for (const c of title.replace(/\\./g, '')) {
    if (c === '{') depth++;
    if (c === '}' && --depth < 0) break;
  }
  return depth ? 'The title’s braces don’t match.' : null;
}

/** The heading commands, from the top: chapters where there are any. */
export function headingNames(
  source: string,
  sections = documentHeadings(source)
): string[] {
  const names = ['section', 'subsection', 'subsubsection'];
  if (sections[0] && source.startsWith('\\chapter', sections[0].node.start))
    names.unshift('chapter');
  return names;
}

/** Where the text of a document without sections ends, and if more follows. */
export function endOfBody(source: string): { at: number; before: boolean } {
  const body = Math.max(source.indexOf(BEGIN), 0);
  const end = source
    .slice(body)
    .search(
      /\\bibliography(style)?\b|\\begin\{thebibliography\}|\\end\{document\}/
    );
  return end < 0
    ? { at: source.length, before: false }
    : { at: body + end, before: true };
}

/** Where a suggested section's heading goes, and the text to put there. */
export function sectionPlace(
  source: string,
  threads: Thread[],
  t: Suggested
): { at: number; text: string; heading: string } {
  const sections = documentHeadings(source);
  const { title, level } = t.section;
  const names = headingNames(source, sections);
  const heading = `\\${names[Math.min(level, names.length) - 1]}{${headingLatex(title)}}`;
  const last = sections.at(-1);
  const on = anchorOf(sections, root(threads, t)) ?? last ?? 'start';
  if (on !== 'start') {
    const to = slot(sections, on, level);
    const first =
      'in' in to &&
      sections.find((s) => s !== to.in && covers(to.in.node, s.heading.start));
    return first
      ? { at: first.node.start, text: `${heading}\n\n`, heading }
      : {
          at: ('in' in to ? to.in : to.after).node.end,
          text: `\n\n${heading}`,
          heading,
        };
  }
  if (sections.length)
    return { at: sections[0].node.start, text: `${heading}\n\n`, heading };
  const { at, before } = endOfBody(source);
  return { at, text: before ? `${heading}\n\n` : `\n\n${heading}`, heading };
}
