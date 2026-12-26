/**
 * The AI-use record in the browser (ADR 0040): one controller following
 * the open document, kept in IndexedDB (in memory when unavailable). It
 * never leaves this browser except in the author's own backups.
 */
import { AiUseController, MemoryAiUse } from './ai-use-controller.ts';
import type { AiUseStore } from './ai-use-controller.ts';
import type { AiUseRecord } from './provenance.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';

let ready: Promise<AiUseStore> | null = null;
const db = () =>
  (ready ??= import('../storage/ai-use-db.ts')
    .then((m): Promise<AiUseStore> => m.IndexedDbAiUse.open())
    .catch(() => new MemoryAiUse()));

export const aiUse = new AiUseController({
  store: {
    get: async (id) => (await db()).get(id),
    put: async (r) => (await db()).put(r),
    delete: async (id) => (await db()).delete(id),
    all: async () => (await db()).all(),
  },
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
});

/** For workspace backups and restores (ADR 0019). */
export const aiUseRecords = {
  /** Only documents with something recorded: the rest say nothing. */
  all: async () => (await (await db()).all()).filter((r) => r.blocks.length),
  async put(record: AiUseRecord) {
    aiUse.release(record.documentId);
    await (await db()).put(record);
  },
  /** After a restore: read the open document's record again. */
  async reload() {
    const { documentId, source } = aiUse.store.getState();
    if (documentId) await aiUse.openDocument(documentId, source);
  },
};

/** Follow the open document; forget a deleted document's record. */
let known = new Set<string>();
function follow({ activeId, activeSource, documents }: WorkspaceStoreState) {
  // activeSource: the document store changes after the workspace store.
  if (activeId && activeId !== aiUse.store.getState().documentId)
    void aiUse.openDocument(activeId, activeSource);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void aiUse.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);
