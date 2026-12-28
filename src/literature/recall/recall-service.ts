/**
 * The index of the author's papers in the browser (ADR 0057): kept in
 * IndexedDB (in memory when unavailable), read from Zotero through the
 * paired plugin, embedded by a server on this computer if one is set.
 */
import { zoteroPluginActions } from '../../references/zotero-plugin-service.ts';
import { bibStore } from '../../store/bib-store.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import { localServer } from './embeddings.ts';
import { MemoryIndex, PaperIndexer } from './paper-index.ts';
import type { IndexStore } from './paper-index.ts';

const SERVER = 'literature-embedding-server';

let ready: Promise<IndexStore> | null = null;

export const embeddingServer = () => readPref(SERVER) ?? '';

/** False when it isn't an address on this computer. '' turns it off. */
export function setEmbeddingServer(address: string): boolean {
  const server = address.trim() ? localServer(address) : '';
  if (server === null) return false;
  writePref(SERVER, server);
  return true;
}

export const paperIndex = new PaperIndexer({
  store: () =>
    (ready ??= import('../../storage/literature-db.ts')
      .then((m): Promise<IndexStore> => m.IndexedDbPapers.open())
      .catch(() => new MemoryIndex())),
  sources: () => bibStore.getState().sources,
  zotero: (name, args) => zoteroPluginActions.callTool(name, args),
  // Read again here: a preference can be edited by hand.
  server: () => localServer(embeddingServer()) ?? '',
  fetch: (url, init) => fetch(url, init),
});
