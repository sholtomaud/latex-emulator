/**
 * What every tool is, and what tools share: the error a caller should
 * read, and an item's summary. Kept apart so tools.ts and zettel-tools.ts
 * don't import each other.
 */
import { entryFromCsl } from '../../src/references/lookup.ts';
import type { ItemSummary, Scope } from './protocol.ts';
import type { PortItem, ZoteroPort } from './port.ts';
import type { Schema } from './validate.ts';

/** A failure the caller should read: returned as an MCP tool error. */
export class ToolError extends Error {}

export const ITEM_KEY: Schema = {
  type: 'string',
  pattern: '^[A-Z0-9]{8}$',
  description: 'A Zotero item key, as returned by search_items.',
};

// Writes one at a time, so two can't pick the same Luhmann ID or both add
// an item that wasn't there.
let queue: Promise<unknown> = Promise.resolve();
export function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  scope: Scope;
  inputSchema: Schema & { type: 'object' };
  annotations: { readOnlyHint: boolean };
  /** `by`: the client's name, for what it leaves in the library. */
  run(
    port: ZoteroPort,
    args: Record<string, unknown>,
    by: string
  ): Promise<unknown>;
}

/** An item as tools report it. */
export function itemSummary(item: PortItem): ItemSummary {
  return {
    key: item.key,
    itemType: item.itemType,
    title: item.fields.title ?? '',
    creators: item.creators.map(
      (c) => c.name ?? [c.lastName, c.firstName].filter(Boolean).join(', ')
    ),
    year: /\d{4}/.exec(item.fields.date ?? '')?.[0] ?? '',
    // Better BibTeX's or Zotero's key; else ours (ADR 0008), from the CSL.
    citationKey: item.citationKey || entryFromCsl(item.csl, new Set()).key,
    uri: `zotero://select/library/items/${item.key}`,
  };
}
