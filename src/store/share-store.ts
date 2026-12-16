import { Store } from '../core/store.ts';

export interface ShareState {
  /** The last review link made for the open document ('' when none). */
  link: string;
  /** What happened: copied, a reviewer's comments added, or a problem. */
  status: string;
}

/** Share for feedback (ADR 0031), shown in the Comments view. */
export const shareStore = new Store<ShareState>({ link: '', status: '' });
