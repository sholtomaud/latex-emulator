/**
 * What the editor needs from the app to complete and explain citation keys.
 * The workspace provides it; Monaco glue (monaco.ts) consumes it.
 */
import type { CiteLookup, CiteLookupMode } from '../references/cite-lookup.ts';
import type { CiteRepair } from '../references/cite-check.ts';
import type { ZoteroSuggestion } from '../references/zotero-suggest.ts';

export interface CitationServices {
  /**
   * The citation key at `offset` in `text` and the library entries to
   * offer (completing) or show (hovering); null outside a citation.
   * Synchronous: Monaco drops a trigger character (`,`) typed while an
   * asynchronous completion request is pending. The library's index comes
   * from the language worker (ADR 0026).
   */
  lookup(text: string, offset: number, mode: CiteLookupMode): CiteLookup | null;
  /** Zotero matches for what was typed ([] when Zotero typeahead is off). */
  zotero(typed: string): Promise<ZoteroSuggestion[]>;
  /**
   * How to repair the undefined citations touching [start, end] (ADR 0034).
   * Zotero is asked only with `lookup`.
   */
  repairs(
    text: string,
    start: number,
    end: number,
    lookup: boolean
  ): Promise<CiteRepair[]>;
  /** A Zotero suggestion was chosen: add its entry to the library. */
  add(suggestion: ZoteroSuggestion): Promise<unknown>;
}
