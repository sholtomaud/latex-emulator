/**
 * Keys an entry used to have (ADR 0100). When duplicates are merged, the
 * entry that stays keeps the others' keys in its `ids` field, biblatex's
 * name for them, which BibTeX styles ignore. A text that still cites one
 * (a saved version, another document) is given the entry under that key
 * too, so it resolves in the preview and compiles with pdflatex. Pure.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import type { BibEntry } from '../latex/bibtex/bib-parser.ts';

/** Before reading anything: most files have none. */
const MAY_HAVE = /\bids\s*=/i;

export const oldKeysOf = (e: BibEntry): string[] =>
  (e.fields.get('ids') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

/** Old key, in lower case → the entry that has it now, in one file. */
export function oldKeys(text: string): Map<string, BibEntry> {
  const out = new Map<string, BibEntry>();
  if (!MAY_HAVE.test(text)) return out;
  const { entries } = parseBibCached(text);
  for (const e of entries)
    for (const k of oldKeysOf(e))
      if (!out.has(k.toLowerCase())) out.set(k.toLowerCase(), e);
  // A key that is an entry's own again means that entry.
  for (const e of entries) out.delete(e.key.toLowerCase());
  return out;
}

/** The entry as written, under another key and without `ids`. */
function under(text: string, e: BibEntry, key: string): string {
  const fields = [...e.raw]
    .filter(([name]) => name !== 'ids')
    .map(([name, raw]) => `  ${name} = ${raw}`);
  const close = text[e.span.end - 1];
  const open = close === ')' ? '(' : '{';
  return `@${e.type}${open}${[key, ...fields].join(',\n')}\n${close}\n\n`;
}

/**
 * The .bib text with a copy of an entry for each old key cited. Each copy
 * is put before its entry, where its macros are defined and a crossref
 * still finds its parent below.
 */
export function withOldKeys(text: string, cited: readonly string[]): string {
  const old = oldKeys(text);
  if (!old.size) return text;
  const wanted = new Map<string, string>();
  for (const key of cited)
    if (old.has(key.toLowerCase()) && !wanted.has(key.toLowerCase()))
      wanted.set(key.toLowerCase(), key);
  const copies = [...wanted]
    .map(([lower, key]) => ({ key, e: old.get(lower)! }))
    .sort((a, b) => b.e.span.start - a.e.span.start);
  let out = text;
  for (const { key, e } of copies)
    out =
      out.slice(0, e.span.start) +
      under(text, e, key) +
      out.slice(e.span.start);
  return out;
}
