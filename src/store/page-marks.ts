import { Store } from '../core/store.ts';

export interface PageMarksState {
  /** Comments and tracked changes are marked on the rendered page. */
  on: boolean;
  /** Their cards are beside the page, so the editor's margin steps aside. */
  beside: boolean;
}

/** Marks on the page (ADR 0043). */
export const pageMarks = new Store<PageMarksState>({
  on: false,
  beside: false,
});
