import { citeContextAt } from '../language/cite-context.ts';
import type { CiteContext } from '../language/cite-context.ts';
import { matchEntries } from './cite-index.ts';
import type { CiteEntry } from './cite-index.ts';

/**
 * What citation typeahead and hovers need at a cursor (ADR 0026): the key
 * under it, and the library entries to offer (completing) or show
 * (hovering). Pure; run in the language worker, or on the main thread
 * when there is none.
 */
export type CiteLookupMode = 'complete' | 'hover';

export interface CiteLookup {
  context: CiteContext;
  entries: CiteEntry[];
}

export function citeLookup(
  entries: CiteEntry[],
  text: string,
  offset: number,
  mode: CiteLookupMode
): CiteLookup | null {
  const context = citeContextAt(text, offset);
  if (!context) return null;
  if (mode === 'complete')
    return { context, entries: matchEntries(entries, context.prefix) };
  const key = text
    .slice(context.replace.start, context.replace.end)
    .toLowerCase();
  return {
    context,
    entries: entries.filter((e) => e.key.toLowerCase() === key).slice(0, 1),
  };
}
