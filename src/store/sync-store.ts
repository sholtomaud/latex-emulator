import { Store } from '../core/store.ts';
import type { LinkStatus } from '../sync/link.ts';

export interface SyncDevice {
  id: string;
  name: string;
  status: LinkStatus;
}

export interface SyncStoreState {
  /** This copy of the app has a relay to pair through. */
  available: boolean;
  devices: SyncDevice[];
  /** The code being shown, or being used, or neither. */
  pairing: { link: string; squares: boolean[][] } | 'joining' | null;
  /** How the last thing went. */
  status: string;
}

/** The devices this one is paired with (ADR 0103). */
export const syncStore = new Store<SyncStoreState>({
  available: false,
  devices: [],
  pairing: null,
  status: '',
});
