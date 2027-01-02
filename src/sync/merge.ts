/**
 * Merging a document changed on two devices (ADR 0103): its text, and the
 * comments, tracked changes, images and labels kept with it. A passage both
 * devices reworded becomes a tracked change: accepting it keeps the text,
 * rejecting it puts the other device's wording back. Pure.
 */
import { shiftAnchor } from '../comments/anchors.ts';
import type { Range } from '../comments/anchors.ts';
import type { Change, TextEdit } from '../changes/changes.ts';
import { newThread } from '../comments/threads.ts';
import type { Message, Thread } from '../comments/threads.ts';
import { parse } from '../latex/parser/parser.ts';
import { mergeText } from './text-merge.ts';
import type { TextMerge } from './text-merge.ts';
import { makeRevision } from './content.ts';
import type { Content, Revision } from './content.ts';

const errors = (source: string) =>
  parse(source).diagnostics.filter((d) => d.severity === 'error').length;

/** The text merged by words, or by whole lines when that would break it. */
function mergeSource(
  kind: Content['kind'],
  base: string | null,
  a: string,
  b: string
): TextMerge {
  const merged = mergeText(base, a, b);
  if (kind === 'bib' || merged.text === a || merged.text === b) return merged;
  const allowed = Math.max(errors(a), errors(b));
  if (errors(merged.text) <= allowed) return merged;
  const byLine = mergeText(base, a, b, 'line');
  return errors(byLine.text) < errors(merged.text) ? byLine : merged;
}

/** Where a range of one side is once `edits` have made the merged text. */
function move<T extends Range>(range: T, edits: TextEdit[]): T {
  return [...edits].reverse().reduce(
    (r, e) =>
      shiftAnchor(r, {
        offset: e.start,
        removed: e.end - e.start,
        inserted: e.text.length,
      }),
    range
  );
}

/** For each key: a side's value where only it changed it, else `a`'s. */
function mergeRecord(
  base: Record<string, string>,
  a: Record<string, string>,
  b: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const pick = a[key] === base[key] ? b[key] : a[key];
    // Changed on one side, taken away on the other: keep it.
    const value = pick ?? (b[key] !== base[key] ? b[key] : undefined);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function mergeThread(a: Thread, b: Thread): Thread {
  const newer = b.updatedAt > a.updatedAt ? b : a;
  const key = (m: Message) => `${m.at}\n${m.author}\n${m.text}`;
  const messages = new Map(
    [...a.messages, ...b.messages].map((m) => [key(m), m])
  );
  return {
    ...newer,
    messages: [...messages.values()].sort(
      (x, y) => x.at - y.at || (key(x) < key(y) ? -1 : 1)
    ),
  };
}

function mergeThreads(
  a: Thread[],
  b: Thread[],
  text: string,
  merged: TextMerge
): Thread[] {
  const place = (t: Thread, edits: TextEdit[]): Thread => {
    const r = move(t.anchor, edits);
    return {
      ...t,
      anchor: r.end > r.start ? { ...r, quote: text.slice(r.start, r.end) } : r,
    };
  };
  const out = new Map(a.map((t) => [t.id, place(t, merged.fromA)]));
  for (const t of b) {
    const theirs = place(t, merged.fromB);
    const mine = out.get(t.id);
    out.set(t.id, mine ? mergeThread(mine, theirs) : theirs);
  }
  return [...out.values()];
}

interface Sides {
  base: Content | null;
  a: Content;
  b: Content;
  /** The devices' names, for the changes a clash makes. */
  names: { a: string; b: string };
  /** When the newer side was written. */
  at: number;
  /** Makes the ids of those changes the same on every device. */
  seed: string;
}

function mergeChanges(
  s: Sides,
  merged: TextMerge
): { changes: Change[]; notes: Thread[] } {
  const before = new Set(s.base?.changes.map((c) => c.id));
  const inA = new Set(s.a.changes.map((c) => c.id));
  const inB = new Set(s.b.changes.map((c) => c.id));
  // Gone from one side: accepted or rejected there.
  const stays = (c: Change, other: Set<string>) =>
    other.has(c.id) || !before.has(c.id);
  const kept = [
    ...s.a.changes
      .filter((c) => stays(c, inB))
      .map((c) => move(c, merged.fromA)),
    ...s.b.changes
      .filter((c) => !inA.has(c.id) && stays(c, inA))
      .map((c) => move(c, merged.fromB)),
  ].filter((c) => c.old !== '' || c.end > c.start);
  const clashes = merged.clashes.map((c, i): Change => {
    const [mine, other] =
      c.kept === 'a' ? [s.names.a, s.names.b] : [s.names.b, s.names.a];
    return {
      id: `${s.seed}-${i}`,
      group: `${s.seed}-${i}`,
      start: c.start,
      end: c.end,
      old: c.other,
      author: 'you',
      name: mine || 'another device',
      at: s.at,
      note: `Both devices changed this. Reject it to use the text from ${other || 'the other device'}.`,
    };
  });
  // In order and never overlapping. A change a clash covers can't stay a
  // change: the wording it held goes in a comment there instead.
  const out = [...clashes];
  const notes: Thread[] = [];
  for (const c of kept) {
    const over = out.find(
      (o) =>
        (c.start < o.end && c.end > o.start) ||
        (c.start === o.start && c.end === o.end)
    );
    if (!over) out.push(c);
    else if (c.old.trim() && !over.old.includes(c.old))
      notes.push(
        newThread({
          id: `${s.seed}-${c.id}`,
          anchor: {
            start: over.start,
            end: over.end,
            quote: merged.text.slice(over.start, over.end),
          },
          author: 'you',
          text: `An earlier change here was merged into a newer one. Its other wording was:\n\n${c.old}`,
          at: s.at,
        })
      );
  }
  out.sort((x, y) => x.start - y.start || x.end - y.end);
  return { changes: out, notes };
}

function mergeContent(s: Sides): Content {
  const { base, a, b } = s;
  const merged = mergeSource(a.kind, base?.source ?? null, a.source, b.source);
  const { changes, notes } =
    a.kind === 'bib' ? { changes: [], notes: [] } : mergeChanges(s, merged);
  return {
    kind: a.kind,
    name: base && a.name === base.name ? b.name : a.name,
    source: merged.text,
    createdAt: Math.min(a.createdAt, b.createdAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    changes,
    threads: [
      ...mergeThreads(a.threads, b.threads, merged.text, merged),
      ...notes,
    ],
    images: mergeRecord(base?.images ?? {}, a.images, b.images),
    labels: mergeRecord(base?.labels ?? {}, a.labels, b.labels),
  };
}

type Whole = Revision & { content: Content | null };

/**
 * The revision two devices' latest make together. Each device makes the
 * same one on its own, whichever of the two it had: the sides are taken in
 * the order of their ids.
 */
export async function mergeRevisions(
  base: Content | null,
  one: Whole,
  two: Whole
): Promise<Whole> {
  const [a, b] = one.id < two.id ? [one, two] : [two, one];
  const at = Math.max(a.at, b.at);
  let content: Content | null;
  // A document deleted on one device and written on since stays.
  if (!a.content || !b.content) content = a.content ?? b.content;
  else if (a.hash === b.hash) content = a.content;
  else
    content = mergeContent({
      base,
      a: a.content,
      b: b.content,
      names: { a: a.device, b: b.device },
      at,
      seed: `${a.id.slice(0, 16)}${b.id.slice(0, 16)}`,
    });
  return makeRevision({
    doc: a.doc,
    parents: [a.id, b.id],
    at,
    device: '',
    content,
  });
}
