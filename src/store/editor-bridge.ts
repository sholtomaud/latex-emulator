import { Store } from '../core/store.ts';
import type { Role } from '../assistant/roles.ts';
import type { Excerpt } from '../assistant/context.ts';
import type { TextEdit } from '../changes/changes.ts';
import type { AiSource } from '../ai-use/provenance.ts';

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

/** Where the caret is, in the source. */
export const caretStore = new Store({ offset: 0 });

/**
 * Requests for <latex-editor>: 'insert' (CustomEvent<InsertRequest>), 'reveal'
 * (CustomEvent<RevealRequest>: select that range and scroll to it),
 * 'focus', 'action' (CustomEvent<string>: one of its menu's commands),
 * 'edit' (CustomEvent<EditRequest>: an edit made for someone else) and
 * 'edits' (CustomEvent<TextEdit[]>: track changes' own, made as they are).
 * The editor calls preventDefault() on the last two once it has made them.
 */
export const editorRequests = new EventTarget();

/** Text of the assistant's, and the model that wrote it (ADR 0040). */
export interface InsertRequest {
  text: string;
  by: AiSource | null;
}

/** Insert text at the cursor, replacing the selection if there is one. */
export function requestInsert(text: string, by: AiSource | null): void {
  editorRequests.dispatchEvent(
    new CustomEvent<InsertRequest>('insert', { detail: { text, by } })
  );
}

/**
 * Make these edits (which don't overlap) as one undo step. False when no
 * editor made them: it isn't loaded, or it is read-only.
 */
export function requestEdits(edits: TextEdit[]): boolean {
  return !editorRequests.dispatchEvent(
    new CustomEvent<TextEdit[]>('edits', { detail: edits, cancelable: true })
  );
}

export interface RevealRequest {
  start: number;
  end: number;
  /** Leave the keyboard where it is. */
  stay?: boolean;
}

/** Select a range of the source and scroll it into view. */
export function requestReveal(
  { start, end }: { start: number; end: number },
  stay = false
): void {
  editorRequests.dispatchEvent(
    new CustomEvent<RevealRequest>('reveal', { detail: { start, end, stay } })
  );
}

/** Put the cursor back in the text. */
export function requestEditorFocus(): void {
  editorRequests.dispatchEvent(new Event('focus'));
}

/** Run one of the editor's own commands, by its id. */
export function requestEditorAction(id: string): void {
  editorRequests.dispatchEvent(
    new CustomEvent<string>('action', { detail: id })
  );
}

/** A change to the document made for someone other than the typing author. */
export interface EditRequest {
  start: number;
  end: number;
  text: string;
  author: 'assistant';
  role?: Role;
  /** The model that wrote it (ADR 0040). */
  by: AiSource | null;
  /** Why, shown with the change while tracking (ADR 0035). */
  note?: string;
}

/** Replace a range of the source, as one undo step; false if it can't be. */
export function requestEdit(edit: EditRequest): boolean {
  return !editorRequests.dispatchEvent(
    new CustomEvent<EditRequest>('edit', { detail: edit, cancelable: true })
  );
}
