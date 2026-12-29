/**
 * Matching a feed with the author's topic, on their device (ADR 0068): the
 * whole feed is downloaded, so nobody learns what it was searched for. Pure.
 */
import { stems } from '../literature/find.ts';

export interface Match<T> {
  item: T;
  /** The author's keywords found in it, as they wrote them. */
  words: string[];
  score: number;
}

/** "soil carbon, peat" or one a line: the phrases, each once. */
export function topicWords(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,;\n]/)
    .map((w) => w.replace(/\s+/g, ' ').trim())
    .filter((w) => {
      const key = w.toLowerCase();
      if (!stems(w).length || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** In a summary a keyword counts for less than in a title. */
const IN_SUMMARY = 0.5;

/**
 * The items any keyword is about, best first. A keyword of several words
 * needs all of them. One that few items have counts for more, so "peat"
 * outweighs "research".
 */
export function matchItems<T extends { title: string; summary: string }>(
  words: string[],
  items: T[]
): Match<T>[] {
  const wanted = words.map((word) => ({ word, stems: stems(word) }));
  const read = items.map((item) => {
    const title = new Set(stems(item.title));
    const all = new Set([...title, ...stems(item.summary)]);
    const has = (where: Set<string>, s: string[]) =>
      s.length > 0 && s.every((w) => where.has(w));
    return {
      item,
      places: wanted.map((w) =>
        has(title, w.stems) ? 1 : has(all, w.stems) ? IN_SUMMARY : 0
      ),
    };
  });
  const weight = wanted.map((_, i) => {
    const n = read.filter((r) => r.places[i]).length;
    return Math.log(1 + items.length / Math.max(1, n));
  });
  return read
    .map(({ item, places }) => ({
      item,
      words: words.filter((_, i) => places[i]),
      score: places.reduce((sum: number, p, i) => sum + p * weight[i], 0),
    }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
}
