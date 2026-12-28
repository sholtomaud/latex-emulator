/**
 * Where each paper is (ADR 0062): the journals it went to, what each said
 * and when, its deadline, and where it goes next. Pure.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { plain } from '../references/cite-index.ts';
import { bibliographyFiles, citedKeys } from '../render/bibliography.ts';

export type State =
  | 'submitted'
  | 'review'
  | 'revise'
  | 'resubmitted'
  | 'accepted'
  | 'published'
  | 'rejected'
  | 'withdrawn';

export const STATE_NAMES: Record<State | 'drafting', string> = {
  drafting: 'Drafting',
  submitted: 'Submitted',
  review: 'Under review',
  revise: 'Revise',
  resubmitted: 'Revision sent',
  accepted: 'Accepted',
  published: 'Published',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

export interface Step {
  state: State;
  /** "2026-12-28" */
  on: string;
  /** The version sent ("1.0.0"), when one was; else ''. */
  version: string;
}

export interface Submission {
  venue: string;
  /** Oldest first; never empty. */
  steps: Step[];
}

export interface PaperRecord {
  /** The document's id, or its own for a paper written elsewhere. */
  id: string;
  /** Kept for when the document is gone. */
  title: string;
  /** Oldest first. */
  submissions: Submission[];
  /** "2027-01-31", or ''. */
  due: string;
  /** What is due then. */
  dueFor: string;
  /** Where to send it next, best first. */
  next: string[];
  updatedAt: number;
}

export const newPaper = (id: string, title: string): PaperRecord => ({
  id,
  title,
  submissions: [],
  due: '',
  dueFor: '',
  next: [],
  updatedAt: 0,
});

/** Where it is now, and with whom. */
export function current(p: PaperRecord): {
  state: State | 'drafting';
  venue: string;
  since: string;
} {
  const last = p.submissions.at(-1);
  const step = last?.steps.at(-1);
  return last && step
    ? { state: step.state, venue: last.venue, since: step.on }
    : { state: 'drafting', venue: '', since: '' };
}

const AFTER: Record<State | 'drafting', State[]> = {
  drafting: ['submitted'],
  submitted: ['review', 'revise', 'accepted', 'rejected', 'withdrawn'],
  review: ['revise', 'accepted', 'rejected', 'withdrawn'],
  revise: ['resubmitted', 'withdrawn', 'rejected'],
  resubmitted: ['review', 'revise', 'accepted', 'rejected', 'withdrawn'],
  accepted: ['published', 'withdrawn'],
  published: [],
  rejected: ['submitted'],
  withdrawn: ['submitted'],
};

/** What can have happened next. */
export const nextStates = (p: PaperRecord): State[] => AFTER[current(p).state];

/** These send a version. */
export const sends = (state: State) =>
  state === 'submitted' || state === 'resubmitted';

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** Write down what happened, or why it can't be. */
export function record(
  p: PaperRecord,
  step: Step,
  venue: string
): { ok: true; paper: PaperRecord } | { ok: false; message: string } {
  const refuse = (message: string) => ({ ok: false as const, message });
  if (!nextStates(p).includes(step.state))
    return refuse('That can’t come next. Remove the last entry first.');
  if (!isDay(step.on)) return refuse('Choose the day it happened.');
  const { since } = current(p);
  if (since && step.on < since)
    return refuse(`That is before the last entry, ${dayText(since)}.`);
  const kept = sends(step.state) ? step : { ...step, version: '' };
  if (step.state === 'submitted') {
    const name = venue.replace(/\s+/g, ' ').trim();
    if (!name) return refuse('Enter where you sent it.');
    return {
      ok: true,
      paper: {
        ...p,
        submissions: [...p.submissions, { venue: name, steps: [kept] }],
        next: p.next.filter((n) => !same(n, name)),
        // What was due has been done.
        due: '',
        dueFor: '',
      },
    };
  }
  const last = p.submissions.at(-1)!;
  return {
    ok: true,
    paper: {
      ...p,
      submissions: [
        ...p.submissions.slice(0, -1),
        { ...last, steps: [...last.steps, kept] },
      ],
      due: '',
      dueFor: '',
    },
  };
}

/** Take back the last entry. */
export function undo(p: PaperRecord): PaperRecord {
  const last = p.submissions.at(-1);
  if (!last) return p;
  const before = p.submissions.slice(0, -1);
  const steps = last.steps.slice(0, -1);
  return {
    ...p,
    submissions: steps.length ? [...before, { ...last, steps }] : before,
  };
}

/** How many times the current journal has asked for a revision. */
export const round = (p: PaperRecord): number =>
  p.submissions.at(-1)?.steps.filter((s) => s.state === 'revise').length ?? 0;

/**
 * Where else it could go: the author's own list first, then the journals
 * the paper cites most, without those it has been to.
 */
export function venueIdeas(
  p: PaperRecord,
  source: string,
  sources: Record<string, string>
): { venue: string; cited: number }[] {
  const count = new Map<string, { venue: string; cited: number }>();
  for (const venue of p.next)
    count.set(venue.toLowerCase(), { venue, cited: 0 });
  const cited = new Set(citedKeys(source).map((k) => k.toLowerCase()));
  for (const file of bibliographyFiles(source)) {
    if (!Object.hasOwn(sources, file)) continue;
    for (const e of parseBibCached(sources[file]).entries) {
      const venue = plain(e.fields.get('journal') ?? '');
      if (!venue || /\barxiv\b/i.test(venue)) continue;
      if (!cited.has('*') && !cited.has(e.key.toLowerCase())) continue;
      const at = count.get(venue.toLowerCase()) ?? { venue, cited: 0 };
      count.set(venue.toLowerCase(), { ...at, cited: at.cited + 1 });
    }
  }
  const planned = [...count.values()].slice(0, p.next.length);
  const others = [...count.values()]
    .slice(p.next.length)
    .sort((a, b) => b.cited - a.cited);
  return [...planned, ...others].filter(
    ({ venue }) => !p.submissions.some((s) => same(s.venue, venue))
  );
}

/** A real day, as a date field gives it. */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const at = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(v);
}

/** The day it is for the author. */
export function today(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export const dayText = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const daysTo = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** "in 5 days", "today", "3 days late" */
export function dueText(due: string, now: string): string {
  const days = daysTo(now, due);
  if (days === 0) return 'today';
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} late`;
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** "since 3 Nov 2026 (55 days)" */
export function sinceText(since: string, now: string): string {
  const days = daysTo(since, now);
  return `since ${dayText(since)}${days > 0 ? ` (${days} ${days === 1 ? 'day' : 'days'})` : ''}`;
}

export type Group = 'you' | 'them' | 'drafting' | 'done';
export const GROUPS: [Group, string][] = [
  ['you', 'Waiting for you'],
  ['them', 'With a journal'],
  ['drafting', 'Drafting'],
  ['done', 'Done'],
];

/** Whose move it is. */
export function groupOf(p: PaperRecord): Group {
  const { state } = current(p);
  if (state === 'published' || state === 'withdrawn') return 'done';
  if (p.due || state === 'revise' || state === 'rejected') return 'you';
  return state === 'drafting' ? 'drafting' : 'them';
}

/** Deadlines first, soonest at the top; then as last changed. */
export const byUrgency = (papers: PaperRecord[]): PaperRecord[] =>
  [...papers].sort(
    (a, b) =>
      (a.due || '9999').localeCompare(b.due || '9999') ||
      b.updatedAt - a.updatedAt
  );

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function parseSteps(v: unknown): Step[] {
  return (Array.isArray(v) ? v : []).flatMap((s: unknown) =>
    isObj(s) &&
    isStr(s.state) &&
    s.state !== 'drafting' &&
    Object.hasOwn(STATE_NAMES, s.state) &&
    isDay(s.on)
      ? [
          {
            state: s.state as State,
            on: s.on,
            version: isStr(s.version) ? s.version : '',
          },
        ]
      : []
  );
}

/** A record from storage or a backup; entries that can't be read are left out. */
export function parsePaper(v: unknown): PaperRecord | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.title)) return null;
  if (!Array.isArray(v.submissions)) return null;
  return {
    id: v.id,
    title: v.title,
    submissions: v.submissions.flatMap((s: unknown) => {
      if (!isObj(s) || !isStr(s.venue)) return [];
      const steps = parseSteps(s.steps);
      return steps.length ? [{ venue: s.venue, steps }] : [];
    }),
    due: isDay(v.due) ? v.due : '',
    dueFor: isStr(v.dueFor) ? v.dueFor : '',
    next: Array.isArray(v.next) ? v.next.filter(isStr) : [],
    updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : 0,
  };
}
