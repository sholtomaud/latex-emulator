/**
 * What to focus on (ADR 0095): everything waiting in the document as one
 * ranked list. Questions only the author can answer come first, and routine
 * edits are one entry however many there are. Worked out from the comments,
 * tracked changes, errors and plan; never stored, and no model is asked. Pure.
 */
import { groupChanges } from '../changes/changes.ts';
import type { Change } from '../changes/changes.ts';
import { awaitsDecision, isSuggestedSection } from '../comments/threads.ts';
import type { Thread } from '../comments/threads.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { Section } from '../latex/sections.ts';
import type { Range } from '../latex/source.ts';

/** In the order they matter. */
export const FOCUS_KINDS = [
  'question',
  'error',
  'review',
  'suggestion',
  'section',
  'edits',
  'unwritten',
] as const;
export type FocusKind = (typeof FOCUS_KINDS)[number];

export interface FocusItem {
  /** The same for as long as it waits. */
  key: string;
  kind: FocusKind;
  title: string;
  /** Why it matters. */
  why: string;
  /** Where it is in the text; null when that text is gone. */
  range: Range | null;
  /** The top-level part of the document it is in; '' when there is none. */
  place: string;
  /** Its comment. */
  thread?: string;
  /** The tracked changes, by group. */
  groups?: string[];
}

export interface FocusInput {
  threads: Thread[];
  changes: Change[];
  diagnostics: Diagnostic[];
  sections: Section[];
  /** Headings with nothing under them. */
  unwritten: { title: string; range: Range }[];
  /** Comments the assistant is working in now: they wait for it. */
  busy?: ReadonlySet<string>;
}

const MAX_TITLE = 140;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function short(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > MAX_TITLE
    ? `${one.slice(0, MAX_TITLE - 1).trimEnd()}…`
    : one;
}

/** A question it asks, outside quotation marks; null when it asks none. */
export function questionIn(text: string): string | null {
  const plain = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/“[^”]*”|"[^"\n]*"/g, (q) => q.replace(/[.?!]/g, ' '));
  for (const m of plain.matchAll(/[^.?!\n]+(?:[.?!](?!\s|$)[^.?!\n]*)*[.?!]*/g))
    if (/\?[!?]*$/.test(m[0])) return m[0].trim();
  return null;
}

const firstSentence = (text: string) =>
  /^[\s\S]*?[.?!](?=\s|$)/.exec(text.trim())?.[0] ?? text;

function threadItem(t: Thread): Omit<FocusItem, 'range' | 'place'> | null {
  const item = { key: `thread:${t.id}`, thread: t.id };
  if (isSuggestedSection(t))
    return {
      ...item,
      kind: 'section',
      title: short(`New section: ${t.section.title}`),
      why: 'Approve it to add its heading, or reject it.',
    };
  if (t.section) return null; // Approved: it shows while it is unwritten.
  const last = t.messages.at(-1);
  if (!last || last.done) return null;
  const asked = last.author === 'you' ? null : questionIn(last.text);
  if (asked && last.author === 'assistant')
    return {
      ...item,
      kind: 'question',
      title: short(asked),
      why: 'Only you can answer this.',
    };
  if (last.author === 'reviewer')
    return {
      ...item,
      kind: 'review',
      title: short(asked ?? firstSentence(last.text)),
      why: `${last.name?.trim() || 'A reviewer'} is waiting for your reply.`,
    };
  if (!awaitsDecision(t)) return null;
  const said = t.messages.findLast((m) => m.author === 'assistant')!;
  return {
    ...item,
    kind: 'suggestion',
    title: short(firstSentence(said.text)),
    why: 'A suggestion to approve or reject.',
  };
}

/** Everything waiting, what matters most first. */
export function focusItems(input: FocusInput): FocusItem[] {
  const items: Omit<FocusItem, 'place'>[] = [];
  for (const t of input.threads) {
    if (t.status !== 'open' || input.busy?.has(t.id)) continue;
    const { start, end } = t.anchor;
    const item = threadItem(t);
    if (item)
      items.push({ ...item, range: end > start ? { start, end } : null });
  }
  const errors = input.diagnostics
    .filter((d) => d.severity === 'error')
    .sort((a, b) => a.range.start - b.range.start);
  if (errors.length)
    items.push({
      key: 'errors',
      kind: 'error',
      title:
        errors.length === 1
          ? short(errors[0].message)
          : `${plural(errors.length, 'error')} in the LaTeX`,
      why: 'The document may not compile until this is fixed.',
      range: errors[0].range,
    });
  const groups = groupChanges(input.changes);
  if (groups.length) {
    const { start, end } = groups[0].changes[0];
    items.push({
      key: 'edits',
      kind: 'edits',
      title: `${plural(groups.length, 'edit')} to accept or reject`,
      why: 'Routine: take these together when you have a moment.',
      range: { start, end },
      groups: groups.map((g) => g.id),
    });
  }
  // By title and its count, so typing above a heading keeps its key.
  const seen = new Map<string, number>();
  for (const { title, range } of input.unwritten) {
    const n = (seen.get(title) ?? 0) + 1;
    seen.set(title, n);
    items.push({
      key: `unwritten:${title}${n > 1 ? `:${n}` : ''}`,
      kind: 'unwritten',
      title: short(`Write “${title}”`),
      why: 'It has a heading and no text yet.',
      range,
    });
  }
  const at = (i: { range: Range | null }) => i.range?.start ?? Infinity;
  return items
    .map((i): FocusItem => ({ ...i, place: placeOf(input.sections, i.range) }))
    .sort(
      (a, b) =>
        FOCUS_KINDS.indexOf(a.kind) - FOCUS_KINDS.indexOf(b.kind) ||
        (at(a) === at(b) ? 0 : at(a) - at(b))
    );
}

const placeOf = (sections: Section[], range: Range | null) =>
  (range && sections.findLast((s) => s.range.start <= range.start)?.title) ||
  '';

/** What only the author can settle, one by one: not edits, errors or writing. */
export const needsAnswer = (items: FocusItem[]) =>
  items.filter((i) =>
    ['question', 'review', 'suggestion', 'section'].includes(i.kind)
  );

/** The first few, with the keys in `order` (a check-in's choice) before the rest. */
export function topItems(
  items: FocusItem[],
  order: readonly string[] = [],
  count = 3
): FocusItem[] {
  const chosen = order.flatMap((key) => items.find((i) => i.key === key) ?? []);
  return [...new Set([...chosen, ...items])].slice(0, count);
}

/**
 * The item to show after stepping from `key`, going round at the ends. When
 * that one has been settled, `was` (its old place in the list) says where to
 * go on from.
 */
export function step(
  items: FocusItem[],
  key: string | null,
  by: 1 | -1,
  was = 0
): FocusItem | null {
  if (!items.length) return null;
  const at = items.findIndex((i) => i.key === key);
  const to = at >= 0 ? at + by : by > 0 ? was : was - 1;
  return items[((to % items.length) + items.length) % items.length];
}
