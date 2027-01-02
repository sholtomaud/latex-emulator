/**
 * What the author has told the assistant, in the browser (ADR 0099): kept in
 * IndexedDB (in memory when that is unavailable), following the open
 * document and forgotten with it.
 */
import { comments } from '../../comments/comments-service.ts';
import { onDeleted } from '../../store/deleted-documents.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../../store/workspace-store.ts';
import { rejectedIn, toldText } from './notes.ts';
import { MemoryNotes, SharedNotes } from './shared-notes.ts';
import type { NotesStore } from './shared-notes.ts';

let ready: Promise<NotesStore> | null = null;
const db = () =>
  (ready ??= import('../../storage/shared-notes-db.ts')
    .then((m): Promise<NotesStore> => m.IndexedDbNotes.open())
    .catch(() => new MemoryNotes()));

export const sharedNotes = new SharedNotes({
  get: async (id) => (await db()).get(id),
  put: async (id, notes) => (await db()).put(id, notes),
  delete: async (id) => (await db()).delete(id),
});

/** For a request about the open document, which the assistant may read. */
export const told = (): string =>
  toldText(
    sharedNotes.store.getState().notes,
    rejectedIn(comments.store.getState().threads)
  );

/** Follow the open document; forget a deleted one's notes. */
function follow({ activeId }: WorkspaceStoreState) {
  if (activeId && activeId !== sharedNotes.store.getState().documentId)
    void sharedNotes.openDocument(activeId);
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);
onDeleted((id) => void sharedNotes.forget(id));
