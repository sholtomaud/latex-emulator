/**
 * How the document is tracking (ADR 0096): what is worth remembering of it
 * at one check-in, and what has changed by the next. A snapshot holds counts,
 * headings and fingerprints, never the text. No model is asked. Pure.
 */
import { paragraphs } from '../assistant/review/paragraphs.ts';
import { needsAnswer } from '../focus/focus.ts';
import type { FocusItem } from '../focus/focus.ts';

export interface Snapshot {
  words: number;
  /** A fingerprint of each paragraph. */
  paragraphs: string[];
  /** Every heading, and those with nothing under them. */
  sections: string[];
  unwritten: string[];
  /** The keys of what needs the author's answer. */
  waiting: string[];
  errors: number;
}

export interface Look {
  source: string;
  words: number;
  sections: string[];
  unwritten: string[];
  errors: number;
  items: FocusItem[];
}

/** FNV-1a: to tell paragraphs apart, not to hide them. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (const c of text.replace(/\s+/g, ' ').trim())
    h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  return (h >>> 0).toString(36);
}

export const snapshot = (l: Look): Snapshot => ({
  words: l.words,
  paragraphs: paragraphs(l.source).map((p) => fingerprint(p.text)),
  sections: l.sections,
  unwritten: l.unwritten,
  waiting: needsAnswer(l.items).map((i) => i.key),
  errors: l.errors,
});

export interface Progress {
  words: number;
  /** Paragraphs that are new or read differently. */
  paragraphs: number;
  added: string[];
  removed: string[];
  /** Headings that had nothing under them and now do. */
  written: string[];
  /** Waiting for the author: new since then, and settled since then. */
  asked: number;
  settled: number;
  errors: number;
}

/** What is in `a` and not in `b`, counting repeats. */
function without(a: string[], b: string[]): string[] {
  const left = [...b];
  return a.filter((x) => {
    const i = left.indexOf(x);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

export function progress(before: Snapshot, now: Snapshot): Progress {
  return {
    words: now.words - before.words,
    paragraphs: without(now.paragraphs, before.paragraphs).length,
    added: without(now.sections, before.sections),
    removed: without(before.sections, now.sections),
    // Gone from the unwritten because it is written, not because it is gone.
    written: without(before.unwritten, now.unwritten).filter((t) =>
      now.sections.includes(t)
    ),
    asked: without(now.waiting, before.waiting).length,
    settled: without(before.waiting, now.waiting).length,
    errors: now.errors - before.errors,
  };
}

const WORDS = 150;
const PARAGRAPHS = 3;
const ANSWERS = 3;

/** Enough has changed for a model to have something new to say. */
export const isMeaningful = (p: Progress) =>
  Math.abs(p.words) >= WORDS ||
  p.paragraphs >= PARAGRAPHS ||
  p.added.length + p.removed.length + p.written.length > 0 ||
  p.asked + p.settled >= ANSWERS;

const count = (n: number, one: string) =>
  `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;
const titles = (list: string[]) => list.map((t) => `“${t}”`).join(', ');

/** What changed, in words; empty when nothing did. */
export function progressLines(p: Progress): string[] {
  const out: string[] = [];
  if (p.words)
    out.push(
      `${count(Math.abs(p.words), 'word')} ${p.words > 0 ? 'added' : 'fewer'}`
    );
  else if (p.paragraphs)
    out.push(`${count(p.paragraphs, 'paragraph')} reworded`);
  if (p.added.length) out.push(`New: ${titles(p.added)}`);
  if (p.removed.length) out.push(`Removed: ${titles(p.removed)}`);
  if (p.written.length) out.push(`Now has text: ${titles(p.written)}`);
  if (p.settled) out.push(`${p.settled} settled`);
  if (p.asked) out.push(`${p.asked} new for you to answer`);
  if (p.errors)
    out.push(
      `${count(Math.abs(p.errors), 'error')} ${p.errors > 0 ? 'more' : 'fewer'}`
    );
  return out;
}
