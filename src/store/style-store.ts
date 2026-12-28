import { Store } from '../core/store.ts';
import type { StyleProfile } from '../latex/lint/style.ts';

/**
 * The open document's house style (ADR 0071): its profile with the author's
 * own switches. The language worker checks the text with it.
 */
export const styleStore = new Store<{ style: StyleProfile | null }>({
  style: null,
});
