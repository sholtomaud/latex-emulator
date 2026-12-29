/** The author, as their CVs and biosketches need them (ADR 0062). Pure. */

export interface Profile {
  /** As it is printed: "Ann B. Lee". */
  name: string;
  /** Other names they published under, one to a line. */
  otherNames: string;
  post: string;
  affiliation: string;
  email: string;
  orcid: string;
  website: string;
  /** What they work on, to follow "works on". */
  interests: string;
  // One to a line, newest first: "2019–2023; PhD, Ecology; University".
  education: string;
  positions: string;
  funding: string;
  awards: string;
  teaching: string;
  service: string;
  /** Keys of works in the library that aren't theirs, or aren't to show. */
  leaveOut: string[];
  updatedAt: number;
}

const TEXTS = [
  'name',
  'otherNames',
  'post',
  'affiliation',
  'email',
  'orcid',
  'website',
  'interests',
  'education',
  'positions',
  'funding',
  'awards',
  'teaching',
  'service',
] as const;

export type ProfileText = (typeof TEXTS)[number];
export const PROFILE_TEXTS: readonly ProfileText[] = TEXTS;

export function parseProfile(v: unknown): Profile | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const texts = Object.fromEntries(
    TEXTS.map((name) => [name, typeof o[name] === 'string' ? o[name] : ''])
  ) as Record<ProfileText, string>;
  return {
    ...texts,
    leaveOut: Array.isArray(o.leaveOut)
      ? o.leaveOut.filter((k) => typeof k === 'string')
      : [],
    updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : 0,
  };
}

export const NO_PROFILE: Profile = parseProfile({})!;

/** "2019–2023; PhD, Ecology; University" → its date, and the rest. */
export const linesOf = (text: string): { when: string; what: string }[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [first, ...rest] = line.split(';').map((s) => s.trim());
      return rest.length && /\d{4}/.test(first)
        ? { when: first, what: rest.filter(Boolean).join(', ') }
        : { when: '', what: [first, ...rest].filter(Boolean).join(', ') };
    });
