import { Store } from '../core/store.ts';
import type { ReviewDock } from '../comments/review-place.ts';
import type { SideView } from '../util/side-views.ts';
import { SIDE_BAR_MIN, makeRoom } from '../util/pane-layout.ts';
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
  /** The preview is in a window of its own (#306, preview-window.ts). */
  previewOut: boolean;
  /** An app-level problem the user must act on ('' when none). */
  notice: string;
  /** Edits can't be saved any more (a newer version took the database). */
  readOnly: boolean;
}

class UiStore extends Store<UiState> {
  /** A panel that opens makes the room it needs (#305), whoever opens it. */
  override setState(change: Partial<UiState>): void {
    const was = this.getState();
    const next = { ...was, ...change };
    const width = globalThis.innerWidth ?? Infinity;
    let room = {};
    if (next.assistantOpen && !was.assistantOpen)
      room = makeRoom(next, 'assistant', width);
    else if (next.explorerOpen && !was.explorerOpen)
      room = makeRoom(next, 'explorer', width);
    super.setState({ ...change, ...room });
  }
}

/** View state of the app chrome. */
export const uiStore = new UiStore({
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
  previewOut: false,
  notice: '',
  readOnly: false,
});
