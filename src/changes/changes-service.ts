/**
 * Tracked changes in the browser (ADR 0035): one controller following the
 * open document, kept in IndexedDB (in memory when that is unavailable),
 * making its edits in the app's editor.
 */
import { ChangesController, MemoryChanges } from './changes-controller.ts';
import type { ChangeStore } from './changes-controller.ts';
import { parseChangeRecord } from './changes.ts';
import type { ChangeRecord } from './changes.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';

let ready: Promise<ChangeStore> | null = null;
const db = () =>
  (ready ??= import('../storage/changes-db.ts')
    .then((m): Promise<ChangeStore> => m.IndexedDbChanges.open())
    .catch(() => new MemoryChanges()));

export const changes = new ChangesController({
  store: {
    get: async (id) => (await db()).get(id),
    put: async (r) => (await db()).put(r),
    delete: async (id) => (await db()).delete(id),
    all: async () => (await db()).all(),
  },
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
  edit: requestEdits,
});

/** For workspace backups and restores (ADR 0019). */
export const changeRecords = {
  all: async () => (await db()).all(),
  get: async (id: string) => parseChangeRecord(await (await db()).get(id)),
  async put(record: ChangeRecord) {
    changes.release(record.documentId);
    await (await db()).put(record);
  },
  /** After a restore: read the open document's changes again. */
  async reload() {
    const { documentId, source } = changes.store.getState();
    if (documentId) await changes.openDocument(documentId, source);
  },
};

/** Follow the open document; forget a deleted document's changes. */
let known = new Set<string>();
function follow({ activeId, activeSource, documents }: WorkspaceStoreState) {
  // activeSource: the document store changes after the workspace store.
  if (activeId && activeId !== changes.store.getState().documentId)
    void changes.openDocument(activeId, activeSource);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void changes.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);
