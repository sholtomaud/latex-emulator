/** Is a work found in Zotero in the references library already? Pure. */
import type { CiteEntry } from './cite-index.ts';
import { asciiFold } from './keys.ts';
import type { ZoteroHit } from './zotero.ts';

const letters = (s: string) =>
  asciiFold(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The entry with the hit's authors, year and title. The keys can't tell:
 * the library's may be the author's own.
 */
export function inLibrary(
  hit: ZoteroHit,
  entries: CiteEntry[]
): CiteEntry | undefined {
  const work = (title: string, authors: string, year: string) =>
    [title, authors, year].map(letters).join('|');
  if (!letters(hit.title)) return undefined;
  const wanted = work(hit.title, hit.creators, hit.year);
  return entries.find((e) => work(e.title, e.authors, e.year) === wanted);
}
