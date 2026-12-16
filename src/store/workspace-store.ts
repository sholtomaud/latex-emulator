import { Store } from '../core/store.ts';
import type { WorkspaceState } from '../workspace/workspace.ts';

export interface WorkspaceStoreState extends WorkspaceState {
  /** Documents have been loaded from storage. */
  ready: boolean;
  /** What the last Save version did ('' when nothing to say). */
  versionStatus: string;
  /** What the last project zip import did (ADR 0028), '' when nothing. */
  importStatus: string;
}

/** The document list and which one is open (published by the workspace). */
export const workspaceStore = new Store<WorkspaceStoreState>({
  documents: [],
  activeId: null,
  activeSource: '',
  versions: [],
  ready: false,
  versionStatus: '',
  importStatus: '',
});
