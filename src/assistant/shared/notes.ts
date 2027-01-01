/**
 * What the author has told the assistant about a document (ADR 0099): a
 * short list of preferences, facts and decisions, so that what is said in
 * the chat is known in a comment and the reviewer, and the other way round.
 * Pure.
 */
import type { Message, Thread } from '../../comments/threads.ts';
import type { Role } from '../roles.ts';

export interface Note {
  /** Its number in this document's list, for the model to name it by. */
  id: number;
  text: string;
  /** ms since the epoch */
  at: number;
  /** Where it was said; none: the author wrote it in the list. */
  role?: Role;
}

/** It goes with every request, so it stays short. */
export const MAX_NOTES = 20;
export const MAX_NOTE = 200;

const tidy = (text: string) =>
  text.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE);

/** The list with this note, in the place of `replaces` if given; or why not. */
export function addNote(
  notes: Note[],
  said: Omit<Note, 'id'>,
  replaces?: number
): Note[] | string {
  const text = tidy(said.text);
  if (!text) return 'There is nothing to note.';
  if (replaces !== undefined && !notes.some((n) => n.id === replaces))
    return `There is no note ${replaces}.`;
  const kept = notes.filter((n) => n.id !== replaces);
  if (kept.some((n) => n.text.toLowerCase() === text.toLowerCase()))
    return kept;
  if (kept.length >= MAX_NOTES)
    return `The list is full (${MAX_NOTES}). Replace a note that no longer matters.`;
  const id = Math.max(0, ...notes.map((n) => n.id)) + 1;
  return [...kept, { ...said, text, id }];
}

/** Put right by the author; emptied, it goes. */
export function editNote(notes: Note[], id: number, words: string): Note[] {
  const text = tidy(words);
  return notes.flatMap((n) => (n.id !== id ? n : text ? { ...n, text } : []));
}

export interface Rejected {
  suggestion: string;
  answer: string;
}

const REJECTED = 5;
/** What Reject puts in a comment (ADR 0083). */
const isRejection = ({ author, text }: Message) =>
  author === 'you' && /^Rejected(\.$|: )/.test(text);
const cut = (text: string) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > MAX_NOTE ? `${t.slice(0, MAX_NOTE - 1)}…` : t;
};

/** The suggestions the author turned down last, from their comments. */
export const rejectedIn = (threads: Thread[]): Rejected[] =>
  threads
    .flatMap((t) => {
      const i = t.messages.findLastIndex(isRejection);
      const before = t.messages
        .slice(0, Math.max(i, 0))
        .findLast((m) => m.author === 'assistant');
      return before
        ? [
            {
              at: t.messages[i].at,
              suggestion: cut(before.text),
              answer: cut(t.messages[i].text),
            },
          ]
        : [];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, REJECTED)
    .map(({ suggestion, answer }) => ({ suggestion, answer }));

/** JSON that can't close the tag it is in. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** For a request about the document; '' when there is nothing to say. */
export function toldText(notes: Note[], rejected: Rejected[]): string {
  const parts = [
    ...(notes.length
      ? [
          `What the author has told you about this document, here or in another part of the app, by number. Follow it, and say so if it no longer fits the text:

<told>
${data(notes.map(({ id, text }) => ({ id, text })))}
</told>`,
        ]
      : []),
    ...(rejected.length
      ? [
          `Suggestions of yours the author rejected last. Don't make them again:

<rejected>
${data(rejected)}
</rejected>`,
        ]
      : []),
  ];
  return parts.join('\n\n');
}
