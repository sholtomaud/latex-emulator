/**
 * A co-author's Word file as tracked changes and comments on the LaTeX
 * (ADR 0045). Compared with what was exported, not with the document as it
 * is now, so the author's own later edits are not mistaken for theirs. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import type { Range } from '../latex/source.ts';
import { compareTokens, matches, tokenize } from './compare.ts';
import type { Token } from './compare.ts';
import type { BodyText, Who, WordComment, WordText } from './reader.ts';
import { Rebase } from './rebase.ts';
import { cutSpans, nearest, wordEdits } from './word-edits.ts';
import type { ByHand } from './word-edits.ts';

/** An export, kept to compare the file that comes back. */
export interface ExportedDocument extends BodyText {
  source: string;
}

export interface ImportedChange {
  /** In the current source's offsets. */
  edits: TextEdit[];
  name: string;
  at: number | null;
}

export interface ImportedThread {
  anchor: Range;
  resolved: boolean;
  messages: { name: string; at: number | null; text: string }[];
}

export interface WordImport {
  changes: ImportedChange[];
  /** The co-author's comments. */
  threads: ImportedThread[];
  /** A note for each change the author has to make by hand. */
  byHand: ImportedThread[];
  /** Changes the document has already. */
  there: number;
  formatting: number;
  /** The file has none of the equations: a program dropped them. */
  equationsLost: boolean;
}

/** Fewer of its words than this in common: some other document. */
const SAME = 0.4;
const SOMEONE = 'Co-author';

const words = (tokens: Token[]) =>
  tokens.filter((t) => t.kind === 'word').length;

function noteFor(c: ByHand): string {
  const what = !c.old
    ? `add “${c.text}”`
    : !c.text
      ? `delete “${c.old}”`
      : `change “${c.old}” to “${c.text}”`;
  return `In the Word file: ${what}. To do by hand: ${c.reason}.`;
}

/** Null when the file is not a copy of this document. */
export function importWord(
  exported: ExportedDocument,
  file: WordText,
  current: string
): WordImport | null {
  const { source } = exported;
  const side = (paras: BodyText['body'], from: string | null) => ({
    paras,
    tokens: tokenize(paras, from),
  });
  const base = side(exported.body, source);
  const word = side(file.body, null);
  const has = (s: typeof base) => s.tokens.some((t) => t.kind === 'math');
  const equationsLost = has(base) && !has(word);
  if (equationsLost) base.tokens = withoutMath(base.tokens);
  const hunks = compareTokens(base.tokens, word.tokens);
  const same = matches(hunks, word.tokens.length);
  const kept = word.tokens.filter(
    (t, i) => t.kind === 'word' && same[i] >= 0
  ).length;
  if (kept < SAME * Math.min(words(base.tokens), words(word.tokens)))
    return null;
  if (!kept && words(base.tokens)) return null;

  // Footnotes: the ones that were there, then compared as text of their own.
  const noteText = new Map<string, string>();
  const old: BodyText['notes'] = [];
  let n = 0;
  word.tokens.forEach((t, i) => {
    if (t.kind !== 'note') return;
    const note = file.notes[n++];
    if (!note) return;
    if (same[i] >= 0) old.push(note);
    else
      noteText.set(
        cutSpans(word.paras[t.para], ...t.at)[0].text,
        note.spans
          .map((s) => s.text)
          .join('')
          .trim()
      );
  });
  const keptMarks = new Set(same.filter((i) => i >= 0));
  const oldBase = exported.notes.filter((_, k) =>
    keptMarks.has(nth(base.tokens, 'note', k))
  );
  const notesBase = side(oldBase, source);
  const notesWord = side(old, null);

  const found = [
    wordEdits({ source, base, word, hunks, noteText }),
    wordEdits({
      source,
      base: notesBase,
      word: notesWord,
      hunks: compareTokens(notesBase.tokens, notesWord.tokens),
    }),
  ];
  const all = found.flatMap((f) => f.edits);
  const rebase = new Rebase(
    source,
    current,
    all.flatMap((c) => c.edits)
  );
  const nameOf = (by: Who | null) =>
    by?.name || file.comments[0]?.messages[0].name || SOMEONE;

  const byHand = found.flatMap((f) => f.byHand);
  const changes: ImportedChange[] = [];
  let there = 0;
  for (const c of all) {
    const edits = c.edits.map((e) => rebase.edit(e));
    if (edits.every((e) => e === 'there')) there++;
    else if (edits.some((e) => typeof e === 'string'))
      byHand.push({
        at: {
          start: c.edits[0].start,
          end: c.edits.at(-1)!.end,
        },
        old: c.edits.map((e) => source.slice(e.start, e.end)).join(' … '),
        text: c.edits
          .map((e) => e.text)
          .join('')
          .trim(),
        reason: 'you have changed this text since the export',
        by: c.by,
      });
    else
      changes.push({
        edits: edits as TextEdit[],
        name: nameOf(c.by),
        at: c.by?.at ?? null,
      });
  }

  /** A place to comment on needs some text in it. */
  const anchor = (r: Range): Range => {
    const { start, end } = rebase.range(r);
    if (end > start) return { start, end };
    const word = /^\s*\S+/.exec(current.slice(start));
    if (word) return { start, end: start + word[0].length };
    return { start: Math.max(0, start - 1), end: start };
  };
  const commented = (c: WordComment): Range => {
    const inside: number[] = [];
    let first = word.tokens.length;
    word.tokens.forEach((t, i) => {
      const from = [t.para, t.at[1]];
      const to = [t.para, t.at[0]];
      if (before(c.from, from) && first > i) first = i;
      if (before(c.from, from) && before(to, c.to) && same[i] >= 0)
        inside.push(same[i]);
    });
    const pieces = inside.flatMap((i) => base.tokens[i].pieces ?? []);
    if (pieces.length)
      return {
        start: Math.min(...pieces.map((p) => p.start)),
        end: Math.max(...pieces.map((p) => p.end)),
      };
    // On new or generated text: the closest that is in the source.
    let i = first;
    while (i > 0 && (same[i] ?? -1) < 0) i--;
    return nearest(base.tokens, Math.max(0, same[i] ?? 0));
  };

  return {
    changes,
    threads: file.comments.map((c) => ({
      anchor: anchor(commented(c)),
      resolved: c.resolved,
      messages: c.messages.map((m) => ({ ...m, name: m.name || SOMEONE })),
    })),
    byHand: byHand.map((c) => ({
      anchor: anchor(c.at),
      resolved: false,
      messages: [
        { name: nameOf(c.by), at: c.by?.at ?? null, text: noteFor(c) },
      ],
    })),
    there,
    formatting: file.formatting,
    equationsLost,
  };
}

/** The tokens without the formulas, and one space where they were. */
function withoutMath(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (const t of tokens) {
    const last = out.at(-1);
    const outer = !last || last.kind === 'mark' || last.kind === 'cell';
    if (t.kind === 'math') continue;
    if (t.kind === 'space' && (outer || last.kind === 'space')) continue;
    if (t.kind === 'mark' || t.kind === 'cell')
      if (last?.kind === 'space') out.pop();
    out.push(t);
  }
  return out;
}

/** `a` is before `b`: a paragraph, then a character in it. */
const before = (a: number[], b: number[]) =>
  a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/** The index of the k-th token of a kind. */
function nth(tokens: Token[], kind: Token['kind'], k: number): number {
  let n = -1;
  return tokens.findIndex((t) => t.kind === kind && ++n === k);
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What came of it, in a sentence or two. */
export function importMessage(
  name: string,
  r: WordImport,
  added: { threads: number; byHand: number },
  exact: boolean
): string {
  const parts = [
    r.changes.length ? count(r.changes.length, 'tracked change') : '',
    added.threads ? count(added.threads, 'comment') : '',
  ].filter(Boolean);
  return [
    parts.length
      ? `Added ${parts.join(' and ')} from the Word file to “${name}”.`
      : `Nothing new in the Word file for “${name}”.`,
    added.byHand
      ? `${count(added.byHand, 'change')} could not be made in the LaTeX: each is a comment saying what to do.`
      : '',
    r.equationsLost
      ? 'The file has no equations left (some programs drop them), so changes to those were not looked for.'
      : '',
    r.formatting
      ? `${count(r.formatting, 'change')} to formatting only stayed in Word.`
      : '',
    exact
      ? ''
      : 'This browser has no record of that export, so the file was compared with the document as it is now.',
  ]
    .filter(Boolean)
    .join(' ');
}
