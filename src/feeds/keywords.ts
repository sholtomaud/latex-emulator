/**
 * Keywords for a document (ADR 0068), from its title and abstract, for the
 * author to edit. Made on the device, without a model. Pure.
 */
import { isSmall, stems } from '../literature/find.ts';
import type { Topic } from '../literature/radar/topic.ts';

/** Words of papers, not of their subjects. */
const PLAIN = new Set(
  (
    'abstract analysis approach based data effect effects evidence find finds ' +
    'however improve improved introduction method methods model models new ' +
    'novel number present presents problem propose proposed provide ' +
    'recent report result results several show shows significant study studies ' +
    'technique two three towards toward use used using work'
  ).split(' ')
);
const MOST = 6;
const LONGEST = 3;
/** A phrase of the title is worth this many mentions in the abstract. */
const IN_TITLE = 3;

/** Runs of telling words: small words and punctuation end one. */
function phrases(text: string): string[][] {
  return text.split(/[^\p{L}\p{N}\s'’-]+/u).flatMap((part) => {
    const runs: string[][] = [[]];
    for (const word of part.split(/\s+/)) {
      if (
        !/\p{L}{3}/u.test(word) ||
        isSmall(word) ||
        PLAIN.has(word.toLowerCase())
      )
        runs.push([]);
      else runs.at(-1)!.push(word);
    }
    return runs.filter((r) => r.length && r.length <= LONGEST);
  });
}

export function suggestKeywords({ title, abstract }: Topic): string[] {
  const found = new Map<string, { text: string; score: number }>();
  const count = (text: string, weight: number) => {
    for (const words of phrases(text)) {
      const key = words.flatMap(stems).join(' ');
      if (!key) continue;
      const seen = found.get(key) ?? {
        text: words.join(' ').toLowerCase(),
        score: 0,
      };
      // A phrase says more than a word.
      seen.score += weight * words.length;
      found.set(key, seen);
    }
  };
  count(title, IN_TITLE);
  count(abstract, 1);
  return [...found.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST)
    .map((f) => f.text);
}
