/**
 * Tracked changes (ADR 0035). The document's text always has every change
 * in it; a change records where its new text is and what was there before,
 * so accepting one only forgets it and rejecting one puts the old text
 * back. Changes are kept in document order and never overlap. Offsets are
 * UTF-16, as Monaco's. Pure.
 */
import { shiftAnchor } from '../comments/anchors.ts';
import type { Author } from '../comments/threads.ts';
import { isRole } from '../assistant/roles.ts';
import type { Role } from '../assistant/roles.ts';
import { diffWords } from './diff.ts';

/** Replace the text from `start` to `end`. */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

export interface Change {
  id: string;
  /** Changes made together (one suggestion) are accepted together. */
  group: string;
  /** The new text's range; empty for a deletion. */
  start: number;
  end: number;
  /** The text that was there; empty for an insertion. */
  old: string;
  author: Author;
  /** A reviewer's name. */
  name?: string;
  /** Where the assistant made it (ADR 0089). */
  role?: Role;
  at: number;
  /** Why, in the assistant's words. */
  note?: string;
}

/** Whose edit it is. */
export interface By {
  author: Author;
  name?: string;
  role?: Role;
  at: number;
  newId: () => string;
  /** One suggestion's edits share a group; typed changes each have their own. */
  group?: string;
  note?: string;
}

/** What is kept for a document. */
export interface ChangeRecord {
  documentId: string;
  /** The text the changes are in, to find them if it changes elsewhere. */
  source: string;
  tracking: boolean;
  changes: Change[];
  updatedAt: number;
}

/** `edits` (which don't overlap) made in `source`. */
export function replaceText(source: string, edits: TextEdit[]): string {
  let out = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/** The text from `start` to `end` as it was before these changes. */
export function before(
  source: string,
  changes: Change[],
  start: number,
  end: number
): string {
  let out = '';
  let at = start;
  for (const c of changes) {
    out += source.slice(at, c.start) + c.old;
    at = c.end;
  }
  return out + source.slice(at, end);
}

/** The document with every change rejected. */
export const baseText = (source: string, changes: Change[]) =>
  before(source, changes, 0, source.length);

const same = (c: Change, by: By) =>
  c.author === by.author &&
  c.name === by.name &&
  c.role === by.role &&
  (by.group === undefined || c.group === by.group);

/** The edit reaches into the change, not just up to its edge. */
const reachesInto = (c: Change, e: TextEdit) =>
  c.start < e.end && c.end > e.start;

function track(
  changes: Change[],
  source: string,
  e: TextEdit,
  by: By
): Change[] {
  let first = -1;
  let last = -1;
  for (const [i, c] of changes.entries())
    if (
      reachesInto(c, e) ||
      (e.start === e.end && c.start < e.start && e.start < c.end) ||
      (same(c, by) && c.start <= e.end && c.end >= e.start)
    ) {
      if (first < 0) first = i;
      last = i;
    }
  let start = e.start;
  let end = e.end;
  if (first < 0) {
    first = changes.findIndex((c) => c.end > e.start);
    if (first < 0) first = changes.length;
    last = first - 1;
  } else {
    // Take in any other change left between those and the edit.
    for (;;) {
      start = Math.min(start, changes[first].start);
      end = Math.max(end, changes[last].end);
      if (first > 0 && changes[first - 1].end > start) first--;
      else if (last + 1 < changes.length && changes[last + 1].start < end)
        last++;
      else break;
    }
  }
  const merged = changes.slice(first, last + 1);
  const delta = e.text.length - (e.end - e.start);
  const old = before(source, merged, start, end);
  const text = source.slice(start, e.start) + e.text + source.slice(e.end, end);

  // An edit within someone else's change edits their suggestion.
  const within = merged.length === 1 && !same(merged[0], by) ? merged[0] : null;
  const inside = within && within.start <= e.start && e.end <= within.end;
  const mine = merged.find((c) => same(c, by));
  const id = mine?.id ?? by.newId();
  const change: Change = inside
    ? { ...within, end: end + delta }
    : {
        id,
        group: by.group ?? mine?.group ?? id,
        start,
        end: end + delta,
        old,
        author: by.author,
        ...(by.name ? { name: by.name } : {}),
        ...(by.role ? { role: by.role } : {}),
        at: by.at,
        ...(by.note ? { note: by.note } : {}),
      };
  return [
    ...changes.slice(0, first),
    ...(old === text ? [] : [change]),
    ...changes
      .slice(last + 1)
      .map((c) => ({ ...c, start: c.start + delta, end: c.end + delta })),
  ];
}

/** An edit nobody tracks: changes move with their text, or go with it. */
function shift(changes: Change[], e: TextEdit): Change[] {
  return changes
    .map((c) =>
      shiftAnchor(c, {
        offset: e.start,
        removed: e.end - e.start,
        inserted: e.text.length,
      })
    )
    .filter((c) => c.old !== '' || c.end > c.start);
}

/**
 * The changes after `edits` to `source` (all in its offsets), recorded as
 * `by`'s, or not recorded when `by` is null. A replacement is recorded word
 * by word.
 */
export function applyEdits(
  changes: Change[],
  source: string,
  edits: TextEdit[],
  by: By | null
): Change[] {
  let result = changes;
  let text = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    const parts =
      by && e.end > e.start && e.text
        ? diffWords(text.slice(e.start, e.end), e.text).map((h) => ({
            start: e.start + h.start,
            end: e.start + h.end,
            text: h.text,
          }))
        : [e];
    for (const part of parts.reverse()) {
      result = by ? track(result, text, part, by) : shift(result, part);
      text = replaceText(text, [part]);
    }
  }
  return result;
}

/**
 * Put back the old text of the changes `pick` picks: the edits to make, and
 * the other changes as they are afterwards.
 */
export function rejectChanges(
  changes: Change[],
  pick: (c: Change) => boolean
): { edits: TextEdit[]; rest: Change[] } {
  const edits: TextEdit[] = [];
  const rest: Change[] = [];
  let delta = 0;
  for (const c of changes) {
    if (!pick(c)) {
      rest.push({ ...c, start: c.start + delta, end: c.end + delta });
      continue;
    }
    const last = edits.at(-1);
    if (last && last.end === c.start) {
      last.end = c.end;
      last.text += c.old;
    } else edits.push({ start: c.start, end: c.end, text: c.old });
    delta += c.old.length - (c.end - c.start);
  }
  return { edits, rest };
}

/** Changes to accept or reject together. */
export interface ChangeGroup {
  id: string;
  changes: Change[];
  author: Author;
  name?: string;
  role?: Role;
  at: number;
  note?: string;
}

/** The groups, in document order. */
export function groupChanges(changes: Change[]): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>();
  for (const c of changes) {
    const g = groups.get(c.group);
    if (g) g.changes.push(c);
    else
      groups.set(c.group, {
        id: c.group,
        changes: [c],
        author: c.author,
        ...(c.name ? { name: c.name } : {}),
        ...(c.role ? { role: c.role } : {}),
        at: c.at,
        ...(c.note ? { note: c.note } : {}),
      });
  }
  return [...groups.values()];
}

export interface ChangeDescription {
  kind: 'inserted' | 'deleted' | 'replaced';
  old: string;
  text: string;
}

export const describeChanges = (
  g: ChangeGroup,
  source: string
): ChangeDescription[] =>
  g.changes.map((c) => ({
    kind: !c.old ? 'inserted' : c.end > c.start ? 'replaced' : 'deleted',
    old: c.old,
    text: source.slice(c.start, c.end),
  }));

/** What a group does, in words, for a message about it. */
export function describeGroup(g: ChangeGroup, source: string): string {
  const quote = (s: string) =>
    `“${s.length > 160 ? `${s.slice(0, 159)}…` : s}”`.replace(/\s+/g, ' ');
  return describeChanges(g, source)
    .map(({ kind, old, text }) =>
      kind === 'inserted'
        ? `Inserted ${quote(text)}.`
        : kind === 'deleted'
          ? `Deleted ${quote(old)}.`
          : `Replaced ${quote(old)} with ${quote(text)}.`
    )
    .join(' ');
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

function parseChange(v: unknown, from: number, length: number): Change | null {
  if (!isObj(v)) return null;
  const { id, group, start, end, old, author, name, role, at, note } = v;
  if (typeof id !== 'string' || typeof group !== 'string') return null;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  const [a, b] = [start as number, end as number];
  if (a < from || b < a || b > length) return null;
  if (typeof old !== 'string' || !isNum(at)) return null;
  if (author !== 'you' && author !== 'assistant' && author !== 'reviewer')
    return null;
  if (note !== undefined && typeof note !== 'string') return null;
  if (name !== undefined && typeof name !== 'string') return null;
  return {
    id,
    group,
    start: a,
    end: b,
    old,
    author,
    ...(name === undefined ? {} : { name }),
    ...(isRole(role) ? { role } : {}),
    at,
    ...(note === undefined ? {} : { note }),
  };
}

/** A record from storage or a backup; malformed changes are dropped. */
export function parseChangeRecord(v: unknown): ChangeRecord | null {
  if (!isObj(v) || typeof v.documentId !== 'string') return null;
  if (typeof v.source !== 'string' || !isNum(v.updatedAt)) return null;
  if (!Array.isArray(v.changes)) return null;
  const changes: Change[] = [];
  for (const raw of v.changes) {
    const c = parseChange(raw, changes.at(-1)?.end ?? 0, v.source.length);
    if (c) changes.push(c);
  }
  return {
    documentId: v.documentId,
    source: v.source,
    tracking: v.tracking === true,
    changes,
    updatedAt: v.updatedAt,
  };
}
