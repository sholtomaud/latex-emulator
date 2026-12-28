/**
 * Style profiles in the browser (ADR 0071): following the open document,
 * kept in IndexedDB (in memory when that is unavailable). The language
 * worker gets the style from the style store.
 */
import { styleStore } from '../store/style-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';
import { MemoryStyles, Styles } from './styles.ts';
import type { StyleRepository } from './styles.ts';

let ready: Promise<StyleRepository> | null = null;
const db = () =>
  (ready ??= import('../storage/style-db.ts')
    .then((m): Promise<StyleRepository> => m.IndexedDbStyles.open())
    .catch(() => new MemoryStyles()));

export const styles = new Styles({
  profiles: async () => (await db()).profiles(),
  putProfile: async (p) => (await db()).putProfile(p),
  deleteProfile: async (name) => (await db()).deleteProfile(name),
  document: async (id) => (await db()).document(id),
  putDocument: async (id, s) => (await db()).putDocument(id, s),
  deleteDocument: async (id) => (await db()).deleteDocument(id),
});

let shown = 'null';
styles.store.addEventListener('change', () => {
  const style = styles.style();
  const now = JSON.stringify(style);
  if (now === shown) return;
  shown = now;
  styleStore.setState({ style });
});

/** Follow the open document; forget a deleted one's choice. */
let known = new Set<string>();
function follow({ activeId, documents }: WorkspaceStoreState) {
  if (activeId && activeId !== styles.store.getState().documentId)
    void styles.openDocument(activeId);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void styles.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);
