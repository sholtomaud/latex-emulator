import { Store } from '../core/store.ts';
import type { ReviewDock } from '../comments/review-place.ts';
import type { SideView } from '../util/side-views.ts';
import { SIDE_BAR_MIN } from '../util/pane-layout.ts';
import type { PreviewPane } from '../util/pane-layout.ts';
import { DEFAULT_WIDTH } from '../assistant/pane.ts';

export interface UiState extends PreviewPane {
  /** The primary side bar is open (ADR 0022). */
  explorerOpen: boolean;
  /** The view it shows. */
  sideView: SideView;
  /** Its width in CSS pixels, dragged from its right edge (#247). */
  sideBarWidth: number;
  /** The secondary side bar, on the right: the Assistant (ADR 0022, 0023). */
  assistantOpen: boolean;
  /** Pinned: a column of the layout. Unpinned: floating (ADR 0023). */
  assistantPinned: boolean;
  /** Its width in CSS pixels, dragged from its left edge. */
  assistantWidth: number;
  /** Comments and changes show beside the text when there's room (ADR 0035). */
  reviewMargin: boolean;
  /** Where they are pinned, if they are (ADR 0094). */
  reviewDock: ReviewDock;
  /** An app-level problem the user must act on ('' when none). */
  notice: string;
  /** Edits can't be saved any more (a newer version took the database). */
  readOnly: boolean;
}

/** View state of the app chrome. */
export const uiStore = new Store<UiState>({
  explorerOpen: false,
  sideView: 'explorer',
  sideBarWidth: SIDE_BAR_MIN,
  view: 'both',
  previewPinned: true,
  previewShare: 0.5,
  assistantOpen: false,
  assistantPinned: true,
  assistantWidth: DEFAULT_WIDTH,
  reviewMargin: true,
  reviewDock: 'auto',
  notice: '',
  readOnly: false,
});
