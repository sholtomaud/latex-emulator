/**
 * What the editor needs from the app to complete and explain citation keys.
 * The workspace provides it; Monaco glue (monaco.ts) consumes it.
 */
import type { CiteLookup, CiteLookupMode } from '../references/cite-lookup.ts';
import type { ZoteroSuggestion } from '../references/zotero-suggest.ts';

export interface CitationServices {
  /**
   * The citation key at `offset` in `text` and the library entries to
   * offer (completing) or show (hovering); null outside a citation.
   * Answered by the language worker where there is one (ADR 0026).
   */
  lookup(
    text: string,
    offset: number,
    mode: CiteLookupMode
  ): Promise<CiteLookup | null>;
  /** Zotero matches for what was typed ([] when Zotero typeahead is off). */
  zotero(typed: string): Promise<ZoteroSuggestion[]>;
  /** A Zotero suggestion was chosen: add its entry to the library. */
  add(suggestion: ZoteroSuggestion): Promise<void>;
}
