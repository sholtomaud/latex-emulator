import { Store } from '../core/store.ts';

/** In another app (ADR 0101): which document is the one it keeps, its paper. */
export const hostedStore = new Store<{ paperId: string | null }>({
  paperId: null,
});
