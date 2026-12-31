/**
 * Words the speech model should expect: the names and terms of the document
 * and of the works it cites. TinyASR leans towards the rarer of them, at
 * most 32. Pure.
 */
import { proseSpans } from '../extensions/prose-spans.ts';
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { citedKeys } from '../render/bibliography.ts';

const MOST = 32;
/** Shorter ones it mostly knows. */
const LONG = 9;

const WORD = /\p{L}[\p{L}\p{M}'’-]*\p{L}/gu;

/** Family names of cited works' authors, as BibTeX writes them. */
function authors(source: string, library: string[]): string[] {
  const cited = new Set(citedKeys(source).map((k) => k.toLowerCase()));
  return library.flatMap((bib) =>
    parseBibCached(bib)
      .entries.filter((e) => cited.has(e.key.toLowerCase()))
      .flatMap((e) => (e.fields.get('author') ?? '').split(/\s+and\s+/i))
      .map((a) => (a.includes(',') ? a.split(',')[0] : a.split(/\s+/).at(-1)!))
      .map((name) => name.replace(/[{}]/g, '').trim())
      // One with TeX accents isn't spelt as it is said.
      .filter((name) => /^[\p{L} '’-]{3,}$/u.test(name) && name !== 'others')
  );
}

export function expectedWords(source: string, library: string[]): string[] {
  const counts = new Map<string, number>();
  for (const { text } of proseSpans(source))
    for (const m of text.matchAll(WORD)) {
      const [word] = m;
      const starts = !/[\p{L}\p{N},;:)]\s+$/u.test(text.slice(0, m.index));
      const name = /^\p{Lu}/u.test(word) && !starts;
      if (word.length < (name ? 4 : LONG)) continue;
      // The first word of a sentence is written as inside one.
      const as = starts ? word[0].toLowerCase() + word.slice(1) : word;
      counts.set(as, (counts.get(as) ?? 0) + (name ? 3 : 1));
    }
  const terms = [...counts]
    .sort(([a, m], [b, n]) => n - m || b.length - a.length)
    .map(([word]) => word);
  return [...new Set([...authors(source, library), ...terms])].slice(0, MOST);
}
