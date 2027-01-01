import { Store } from '../core/store.ts';

export interface PageMarksState {
  /** Comments and tracked changes are marked on the rendered page. */
  on: boolean;
  /** Their cards are level with the page, which has to know its source. */
  level: boolean;
}

/** Marks on the page (ADR 0043). */
export const pageMarks = new Store<PageMarksState>({
  on: false,
  level: false,
});
