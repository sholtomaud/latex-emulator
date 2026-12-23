import { Store } from '../core/store.ts';
import type { Excerpt } from '../assistant/context.ts';

/**
 * What other parts of the app need from the editor without reaching into
 * it (AGENTS.md §3): the current selection, and requests to insert text.
 * <latex-editor> publishes the one and handles the other.
 */
export interface EditorBridgeState {
  /** The selected lines, or null when nothing is selected. */
  selection: Excerpt | null;
}

export const editorBridge = new Store<EditorBridgeState>({ selection: null });

/**
 * Requests for <latex-editor>: 'insert' (CustomEvent<string>), 'reveal'
 * (CustomEvent<{ start, end }>: select that range and scroll to it) and
 * 'edit' (CustomEvent<EditRequest>: replace a range; the editor calls
 * preventDefault() once it has).
 */
export const editorRequests = new EventTarget();

/** Insert text at the cursor, replacing the selection if there is one. */
export function requestInsert(text: string): void {
  editorRequests.dispatchEvent(
    new CustomEvent<string>('insert', { detail: text })
  );
}

/** Select a range of the source and scroll it into view. */
export function requestReveal(range: { start: number; end: number }): void {
  editorRequests.dispatchEvent(
    new CustomEvent<{ start: number; end: number }>('reveal', {
      detail: range,
    })
  );
}

/** A change to the document made for someone other than the typing author. */
export interface EditRequest {
  start: number;
  end: number;
  text: string;
  author: 'assistant';
}

/** Replace a range of the source, as one undo step; false if it can't be. */
export function requestEdit(edit: EditRequest): boolean {
  return !editorRequests.dispatchEvent(
    new CustomEvent<EditRequest>('edit', { detail: edit, cancelable: true })
  );
}
