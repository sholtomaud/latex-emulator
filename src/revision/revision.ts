/**
 * A revision (ADR 0044): the reviewers' points on a document, the reply to
 * each, and the changes that answer it. Pure.
 */
import type { Thread } from '../comments/threads.ts';
import type { PassageRef } from './passages.ts';

export interface Point {
  id: string;
  /** "Reviewer 1", "Editor", or a reviewer's name. */
  reviewer: string;
  text: string;
  reply: string;
  /** The changes that answer it. */
  changes: PassageRef[];
  /** Who is answering it, when more than one author is. */
  who?: string;
  /** The review round it came in; the first when absent. */
  round?: number;
}

export const roundOf = (p: Point) => p.round ?? 1;

export interface RevisionRecord {
  documentId: string;
  points: Point[];
  updatedAt: number;
}

const HEADING =
  /^\W*((?:reviewer|referee|review)\b[\s#:]*(?:number\s+|no\.?\s*)?(\d{1,2}|[A-Z]|one|two|three|four)?|(?:associate |handling |academic )?editor)\b(?:'s|’s)?(?: comments?| report| remarks?)?(?: to (?:the )?authors?)?\W*$/i;
const NUMBERS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
};
/** "1.", "2)", "(3)", "R1.2:", "Comment 4:", "Q5." at the start of a point. */
const ITEM =
  /^\s*(?:\(\d{1,2}\)|\d{1,2}(?:\.\d{1,2})?[.):]|(?:R\d{1,2}[.-]|Q|C|(?:comment|point|question)\s*#?\s*)\d{1,2}[.):]?|[-•*–])\s+/i;

function reviewerOf(line: string): string | null {
  const m = HEADING.exec(line);
  if (!m) return null;
  if (/editor/i.test(m[1])) return 'Editor';
  const n = m[2]?.toLowerCase();
  if (!n) return 'Reviewer';
  return `Reviewer ${NUMBERS[n] ?? n.toUpperCase()}`;
}

/**
 * The points in a decision letter or report, as pasted: a heading such as
 * "Reviewer 2" starts a reviewer; under it, numbered or bulleted comments
 * are a point each (with their further paragraphs), or else each paragraph.
 */
export function splitReport(
  report: string
): Pick<Point, 'reviewer' | 'text'>[] {
  const out: Pick<Point, 'reviewer' | 'text'>[] = [];
  let reviewer = 'Reviewer 1';
  let lines: string[] = [];
  const flush = () => {
    const numbered = lines.some((l) => ITEM.test(l));
    const points: string[] = [];
    let open = false;
    let blank = true;
    for (const line of lines) {
      const text = line.trim();
      if (!text) {
        blank = true;
        continue;
      }
      const starts = numbered ? ITEM.test(line) : blank;
      if (starts || !points.length || (!open && blank))
        points.push(text.replace(ITEM, ''));
      else points[points.length - 1] += `${blank ? '\n\n' : ' '}${text}`;
      open ||= numbered && starts;
      blank = false;
    }
    out.push(...points.map((text) => ({ reviewer, text })));
    lines = [];
  };
  for (const line of report.replace(/\r\n?/g, '\n').split('\n')) {
    const next = reviewerOf(line);
    if (next === null) lines.push(line);
    else {
      flush();
      reviewer = next;
    }
  }
  flush();
  return out;
}

/** Reviewers' comments that came back from a shared link, as points. */
export const pointsFromThreads = (
  threads: Thread[]
): Pick<Point, 'reviewer' | 'text'>[] =>
  threads
    .filter((t) => t.openedBy === 'reviewer')
    .map((t) => {
      const [first] = t.messages;
      const quote = t.anchor.quote.replace(/\s+/g, ' ').trim();
      return {
        reviewer: first.name?.trim() || 'Reviewer',
        text: quote ? `On “${quote}”: ${first.text}` : first.text,
      };
    });

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** A record from storage; malformed points are dropped. */
export function parseRevision(v: unknown): RevisionRecord | null {
  if (!isObj(v) || !isStr(v.documentId) || !Array.isArray(v.points))
    return null;
  const points: Point[] = [];
  for (const p of v.points) {
    if (!isObj(p) || !isStr(p.id) || !isStr(p.reviewer)) continue;
    if (!isStr(p.text) || !isStr(p.reply) || !Array.isArray(p.changes))
      continue;
    points.push({
      id: p.id,
      reviewer: p.reviewer,
      text: p.text,
      reply: p.reply,
      changes: p.changes
        .filter((c) => isObj(c) && isStr(c.old) && isStr(c.text))
        .map((c) => ({ old: c.old, text: c.text })),
      ...(isStr(p.who) && p.who ? { who: p.who } : {}),
      ...(Number.isInteger(p.round) && Number(p.round) > 1
        ? { round: Number(p.round) }
        : {}),
    });
  }
  return {
    documentId: v.documentId,
    points,
    updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : 0,
  };
}
