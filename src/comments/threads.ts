/**
 * Comment threads (ADR 0025): anchored to the source, with messages from
 * the author ("you") or the assistant. The assistant may reply anywhere
 * but resolves only the threads it opened. Pure.
 */
import type { Anchor } from './anchors.ts';
import { assistantLabel, isRole } from '../assistant/roles.ts';
import type { Role } from '../assistant/roles.ts';

/** A reviewer comments through a shared link (ADR 0031). */
export type Author = 'you' | 'assistant' | 'reviewer';

/** Who is speaking: the assistant may say in which role. */
export type Voice = Author | Role;

export interface Message {
  author: Author;
  /** Where the assistant said it (ADR 0089); older comments have none. */
  role?: Role;
  /** A reviewer's name, as they gave it. */
  name?: string;
  text: string;
  /** ms since the epoch */
  at: number;
  /** Changes the assistant made to the text before saying this (ADR 0083). */
  edits?: number;
  /** The assistant has nothing more to suggest or ask here (ADR 0098). */
  done?: true;
}

/**
 * A section the assistant suggests (ADR 0084). Its thread is on the heading
 * it goes after or in, until it is approved; then on its own.
 */
export interface PlannedSection {
  title: string;
  /** What it would hold. */
  about: string;
  /** 1 for the document's top headings, 2 for those in them… */
  level: number;
  /** The suggested section (a thread) it follows, or is in, until that is settled. */
  after?: string;
  /** Approved: its heading is in the document. */
  added?: true;
}

export interface Thread {
  id: string;
  anchor: Anchor;
  openedBy: Author;
  status: 'open' | 'resolved';
  messages: Message[];
  updatedAt: number;
  section?: PlannedSection;
  /** The tracked changes it discusses, by their group (ADR 0092). */
  change?: string;
}

const signedBy = (v: Voice): Pick<Message, 'author' | 'role'> =>
  isRole(v) ? { author: 'assistant', role: v } : { author: v };

export function newThread(t: {
  id: string;
  anchor: Anchor;
  author: Voice;
  name?: string;
  text: string;
  at: number;
  section?: PlannedSection;
}): Thread {
  const first: Message = {
    ...signedBy(t.author),
    ...(t.name ? { name: t.name } : {}),
    text: t.text.trim(),
    at: t.at,
  };
  return {
    id: t.id,
    anchor: t.anchor,
    openedBy: first.author,
    status: 'open',
    messages: [first],
    updatedAt: t.at,
    ...(t.section ? { section: t.section } : {}),
  };
}

/** Who wrote a message, for display. */
export function authorLabel(
  m: Pick<Message, 'author' | 'name' | 'role'> & Partial<Message>
): string {
  if (m.author === 'reviewer') return m.name?.trim() || 'Reviewer';
  if (m.author === 'you') return m.name ? `You, on ${m.name}` : 'You';
  return assistantLabel(m.role);
}

/** The role the assistant answers a thread in: the last it had there. */
export const roleIn = (t: Thread): Role =>
  t.messages.findLast((m) => m.role)?.role ?? (t.section ? 'plan' : 'review');

export function addMessage(
  thread: Thread,
  author: Voice,
  text: string,
  at: number,
  edits = 0,
  done = false
): Thread {
  const body = text.trim();
  if (!body) return thread;
  return {
    ...thread,
    messages: [
      ...thread.messages,
      {
        ...signedBy(author),
        text: body,
        at,
        ...(edits ? { edits } : {}),
        ...(done ? { done } : {}),
      },
    ],
    updatedAt: at,
    // Its own comment closes with it; the author's waits for the author.
    ...(done && thread.openedBy === 'assistant' ? { status: 'resolved' } : {}),
  };
}

/** The assistant has written in it: it answers replies there (ADR 0083). */
export const hasAssistant = (thread: Thread) =>
  thread.messages.some((m) => m.author === 'assistant');

/**
 * A suggestion of the assistant's to approve or reject: it has said
 * something, not yet changed the text for it, and not said it is finished.
 */
export function awaitsDecision(thread: Thread): boolean {
  if (thread.status !== 'open' || thread.change) return false;
  const last = thread.messages.findLast((m) => m.author === 'assistant');
  return !!last && !last.edits && !last.done;
}

/**
 * The assistant can say it is finished with a thread: not one about a change
 * that waits for the author, nor an approved section still to be written.
 */
export const canFinish = (t: Thread) => !t.change && !t.section?.added;

/** A suggested section the author hasn't settled. */
export const isSuggestedSection = (
  t: Thread
): t is Thread & { section: PlannedSection } =>
  t.status === 'open' && !!t.section && !t.section.added;

/** Its card is its tracked change's own (ADR 0092). */
export const isOnChange = (t: Thread) => t.status === 'open' && !!t.change;

/** You resolve any thread; the assistant only those it opened; a reviewer none. */
export const canResolve = (thread: Thread, who: Author) =>
  who === 'you' || (who === 'assistant' && thread.openedBy === 'assistant');

export function setResolved(
  thread: Thread,
  resolved: boolean,
  who: Author,
  at: number
): Thread {
  if (!canResolve(thread, who)) return thread;
  return { ...thread, status: resolved ? 'resolved' : 'open', updatedAt: at };
}

/**
 * Open threads first, then resolved; each in document order, with those
 * whose text is gone (a collapsed anchor) at the end.
 */
export function sortThreads(threads: Thread[]): Thread[] {
  const lost = (t: Thread) => (t.anchor.end > t.anchor.start ? 0 : 1);
  return [...threads].sort(
    (a, b) =>
      (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) ||
      lost(a) - lost(b) ||
      a.anchor.start - b.anchor.start
  );
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isAuthor = (v: unknown): v is Author =>
  v === 'you' || v === 'assistant' || v === 'reviewer';

function parseSection(v: unknown): PlannedSection | null {
  if (!isObj(v) || typeof v.title !== 'string' || !isNum(v.level)) return null;
  return {
    title: v.title,
    about: typeof v.about === 'string' ? v.about : '',
    level: v.level,
    ...(typeof v.after === 'string' ? { after: v.after } : {}),
    ...(v.added === true ? { added: true } : {}),
  };
}

function parseThread(v: unknown): Thread | null {
  if (!isObj(v) || typeof v.id !== 'string' || !isObj(v.anchor)) return null;
  const a = v.anchor;
  if (!isNum(a.start) || !isNum(a.end) || typeof a.quote !== 'string')
    return null;
  if (!isAuthor(v.openedBy) || (v.status !== 'open' && v.status !== 'resolved'))
    return null;
  if (!Array.isArray(v.messages) || !isNum(v.updatedAt)) return null;
  const messages: Message[] = [];
  for (const m of v.messages) {
    if (
      !isObj(m) ||
      !isAuthor(m.author) ||
      typeof m.text !== 'string' ||
      !isNum(m.at) ||
      (m.name !== undefined && typeof m.name !== 'string') ||
      (m.edits !== undefined && !isNum(m.edits))
    )
      return null;
    messages.push({
      author: m.author,
      ...(isRole(m.role) ? { role: m.role } : {}),
      ...(typeof m.name === 'string' ? { name: m.name } : {}),
      text: m.text,
      at: m.at,
      ...(isNum(m.edits) ? { edits: m.edits } : {}),
      ...(m.done === true ? { done: true as const } : {}),
    });
  }
  const section = parseSection(v.section);
  return {
    id: v.id,
    anchor: { start: a.start, end: a.end, quote: a.quote },
    openedBy: v.openedBy,
    status: v.status,
    messages,
    updatedAt: v.updatedAt,
    ...(section ? { section } : {}),
    ...(typeof v.change === 'string' ? { change: v.change } : {}),
  };
}

/** Threads read from storage or a backup: malformed ones are dropped. */
export function parseThreads(v: unknown): Thread[] {
  if (!Array.isArray(v)) return [];
  return v.map(parseThread).filter((t): t is Thread => t !== null);
}
