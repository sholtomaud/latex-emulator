/**
 * Asking the indexes (ADR 0057): a question's keywords, one search across
 * all of them, and a ranking that needs no model. Pure: fetch is passed in.
 */
import { asciiFold } from '../references/keys.ts';
import { INDEXES } from './indexes.ts';
import type { IndexKeys, PaperIndex } from './indexes.ts';
import { mergePapers } from './paper.ts';
import type { Paper } from './paper.ts';

/** Words of a question that say nothing of its subject. */
const SMALL = new Set(
  (
    'a about after all also an and any are as at be been before being between ' +
    'both but by can could did do does doing done during each for from had ' +
    'has have having how if in into is it its itself may might more most ' +
    'much must no nor not of on one only or other our over papers paper same ' +
    'should so some still such than that the their them then there these ' +
    'they this those through to too under up us very was we were what when ' +
    'where whether which while who whom whose why will with within without ' +
    'would you your'
  ).split(' ')
);
/** Whether a word says nothing of a text's subject. */
export const isSmall = (word: string) => SMALL.has(word.toLowerCase());
const MAX_WORDS = 10;

const wordsOf = (text: string) =>
  text.match(/[\p{L}\p{N}]+(?:[-'’.][\p{L}\p{N}]+)*/gu) ?? [];

/**
 * The words of a question worth searching for: the indexes match words,
 * not questions. Punctuation goes too, as some of it is query syntax.
 */
export function keywords(question: string, most = MAX_WORDS): string {
  const seen = new Set<string>();
  const words = wordsOf(question).filter((w) => {
    const lower = w.toLowerCase();
    if (w.length < 2 || SMALL.has(lower) || seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });
  return (words.length ? words.slice(0, most) : wordsOf(question)).join(' ');
}

export interface FindOptions {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  signal: AbortSignal;
  keys: IndexKeys;
  indexes?: PaperIndex[];
}

export interface Found {
  /** Each work once, the best placed first. */
  papers: Paper[];
  /** The indexes that didn't answer, and why. */
  problems: string[];
}

async function ask(
  index: PaperIndex,
  query: string,
  { fetch, signal, keys }: FindOptions
): Promise<Paper[] | string> {
  let response: Response;
  try {
    response = await fetch(index.request(query, keys).url, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    return `${index.name} couldn’t be reached`;
  }
  if (response.status === 429) return `${index.name} is busy (429)`;
  if (!response.ok) return `${index.name} answered ${response.status}`;
  try {
    return index.parse(await response.json());
  } catch {
    return `${index.name}’s answer could not be read`;
  }
}

/** Every index at once; one that fails doesn't stop the others. */
export async function findPapers(
  queries: string[],
  options: FindOptions
): Promise<Found> {
  const answers = await Promise.all(
    (options.indexes ?? INDEXES).flatMap((index) =>
      (index.many ? queries : queries.slice(0, 1)).map((q) =>
        ask(index, q, options)
      )
    )
  );
  return {
    papers: mergePapers(answers.filter((a) => typeof a !== 'string')),
    problems: [...new Set(answers.filter((a) => typeof a === 'string'))],
  };
}

/** Near enough to a stem: laws → law, scaling → scal. */
const stem = (word: string) =>
  asciiFold(word)
    .toLowerCase()
    .replace(/(?<=...)(?:ing|ed|es|s)$/, '');
export const stems = (text: string): string[] =>
  wordsOf(text)
    .filter((w) => !SMALL.has(w.toLowerCase()))
    .map(stem);

export interface Ranked {
  paper: Paper;
  /** 0 to 100. */
  relevance: number;
}

/**
 * How much of the question each paper covers: a word in the title counts
 * in full, in the abstract by half. The indexes' own order (`papers`)
 * settles the rest. Retracted papers go last.
 */
export function rankByWords(question: string, papers: Paper[]): Ranked[] {
  const wanted = [...new Set(stems(question))];
  return papers
    .map((paper, i) => {
      const title = new Set(stems(paper.title));
      const abstract = new Set(stems(paper.abstract));
      const covered = wanted.reduce(
        (n, w) => n + (title.has(w) ? 1 : abstract.has(w) ? 0.5 : 0),
        0
      );
      const place = 1 - i / papers.length;
      return {
        paper,
        relevance: Math.round(
          85 * (covered / Math.max(1, wanted.length)) + 15 * place
        ),
      };
    })
    .sort(
      (a, b) =>
        Number(a.paper.retracted) - Number(b.paper.retracted) ||
        b.relevance - a.relevance
    );
}
