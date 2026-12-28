/**
 * Who has published on it lately (ADR 0058). Only what the papers' public
 * records say: a name, an ORCID and an institution. Pure.
 */
import type { Paper, PaperAuthor } from '../paper.ts';

export interface Person extends PaperAuthor {
  /** Titles of their papers here. */
  papers: string[];
}

export interface People {
  /** The institutions among them. */
  groups: number;
  people: Person[];
}

const MOST = 8;
/** Longer author lists: the first (did it) and the last (whose group). */
const FEW = 3;

const same = (a: string) =>
  a
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();

export function activePeople(
  papers: Paper[],
  { since, not }: { since: number; not: string[] }
): People {
  const own = new Set(not.map(same));
  const found = new Map<string, Person>();
  for (const { year, title, authors } of papers) {
    if (!(Number(year) >= since)) continue;
    const who = authors.length > FEW ? [authors[0], authors.at(-1)!] : authors;
    for (const a of who) {
      if (own.has(same(a.name))) continue;
      const id = a.orcid ?? `${same(a.name)}|${a.institution ?? ''}`;
      const known = found.get(id);
      if (known) known.papers.push(title);
      else found.set(id, { ...a, papers: [title] });
    }
  }
  const people = [...found.values()]
    .sort((a, b) => b.papers.length - a.papers.length)
    .slice(0, MOST);
  return {
    people,
    groups: new Set(people.map((p) => p.institution).filter(Boolean)).size,
  };
}
