import { hostedStore } from './hosted-store.ts';
import { workspaceStore } from './workspace-store.ts';

/**
 * Call `forget` with the id of each document the author deletes, now that
 * it is gone. Not for one that goes because the app around this one opened
 * another paper (ADR 0102): that one comes back.
 */
export function onDeleted(forget: (id: string) => void): void {
  let known = new Set<string>();
  const look = () => {
    const ids = new Set(workspaceStore.getState().documents.map((d) => d.id));
    if (!hostedStore.getState().opening)
      for (const id of known) if (!ids.has(id)) forget(id);
    known = ids;
  };
  look();
  workspaceStore.addEventListener('change', look);
}
