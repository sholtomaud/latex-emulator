/**
 * Timestamps and deposits in the browser (ADR 0060): the records, which
 * follow the open document, kept in IndexedDB (in memory when unavailable).
 * What talks to the network is loaded when it is first used.
 */
import { MemoryProvenance, ProvenanceRecords } from './provenance-records.ts';
import type { ProvenanceStore } from './provenance-records.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import type { SavedVersion } from '../workspace/workspace.ts';

let ready: Promise<ProvenanceStore> | null = null;
const db = () =>
  (ready ??= import('../storage/provenance-db.ts')
    .then((m): Promise<ProvenanceStore> => m.IndexedDbProvenance.open())
    .catch(() => new MemoryProvenance()));

export const provenanceRecords = new ProvenanceRecords(
  {
    get: async (id) => (await db()).get(id),
    put: async (r) => (await db()).put(r),
    delete: async (id) => (await db()).delete(id),
    all: async () => (await db()).all(),
  },
  () => Date.now()
);

const EVERY = 'timestamp-versions';
/** The author asked for a timestamp on every version they save. */
export const timestampsEvery = () => readPref(EVERY) === 'true';
export const setTimestampsEvery = (on: boolean) => writePref(EVERY, String(on));

/** A version was just saved: timestamp it, if the author asked for that. */
export function timestampSaved(saved: SavedVersion): void {
  if (saved.created && timestampsEvery())
    void import('./deposit-service.ts').then((m) => m.timestamp(saved.id));
}

/** Follow the open document; forget a deleted document's record. */
let known = new Set<string>();
let open: string | null = null;
function follow({ activeId, documents }: WorkspaceStoreState) {
  if (activeId && activeId !== open) void provenanceRecords.open(activeId);
  open = activeId;
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void provenanceRecords.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);
