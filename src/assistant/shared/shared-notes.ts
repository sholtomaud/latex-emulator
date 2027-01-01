/**
 * The list of what the author has told the assistant, for the open document
 * (ADR 0099). Where it is kept is passed in; shared-service.ts wires it to
 * the browser.
 */
import { Store } from '../../core/store.ts';
import { addNote, editNote } from './notes.ts';
import type { Note } from './notes.ts';

export interface NotesStore {
  get(documentId: string): Promise<Note[] | undefined>;
  put(documentId: string, notes: Note[]): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryNotes implements NotesStore {
  private notes = new Map<string, Note[]>();
  async get(id: string) {
    return this.notes.get(id);
  }
  async put(id: string, notes: Note[]) {
    this.notes.set(id, notes);
  }
  async delete(id: string) {
    this.notes.delete(id);
  }
}

export interface SharedNotesState {
  documentId: string | null;
  notes: Note[];
}

export class SharedNotes {
  readonly store = new Store<SharedNotesState>({ documentId: null, notes: [] });
  private kept: NotesStore;
  private opening: Promise<void> = Promise.resolve();

  constructor(kept: NotesStore) {
    this.kept = kept;
  }

  openDocument(documentId: string): Promise<void> {
    this.store.setState({ documentId, notes: [] });
    return (this.opening = this.load(documentId));
  }

  private async load(documentId: string) {
    const notes = await this.kept.get(documentId).catch(() => undefined);
    if (notes && this.store.getState().documentId === documentId)
      this.store.setState({ notes });
  }

  /** Why it can't be noted, or null once it is. */
  async add(said: Omit<Note, 'id'>, replaces?: number): Promise<string | null> {
    const { documentId } = this.store.getState();
    await this.opening;
    const now = this.store.getState();
    if (!documentId || now.documentId !== documentId)
      return 'Another document was opened.';
    const notes = addNote(now.notes, said, replaces);
    if (typeof notes === 'string') return notes;
    await this.save(notes);
    return null;
  }

  /** The author puts one right; emptied, it goes. */
  async edit(id: number, text: string) {
    await this.opening;
    await this.save(editNote(this.store.getState().notes, id, text));
  }

  private async save(notes: Note[]) {
    const { documentId } = this.store.getState();
    this.store.setState({ notes });
    if (documentId)
      await this.kept.put(documentId, notes).catch(() => undefined);
  }

  forget(documentId: string): Promise<void> {
    return this.kept.delete(documentId);
  }
}
