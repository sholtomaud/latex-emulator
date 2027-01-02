import { Store } from '../core/store.ts';

/**
 * In another app (ADR 0101): which document is the one it keeps, its paper,
 * and whether it is replacing one paper with another now.
 */
export const hostedStore = new Store<{
  paperId: string | null;
  opening: boolean;
}>({ paperId: null, opening: false });
