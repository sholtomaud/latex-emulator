import type { Note } from '../assistant/shared/notes.ts';
import type { NotesStore } from '../assistant/shared/shared-notes.ts';

/**
 * What the author has told the assistant about each document (ADR 0099), in
 * a database of its own like the chats, and left out of backups like them.
 */

const DB_NAME = 'latex-emulator-shared-notes';
const STORE = 'notes';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbNotes implements NotesStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbNotes> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbNotes(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  async get(id: string): Promise<Note[] | undefined> {
    return request(this.store('readonly').get(id));
  }

  async put(id: string, notes: Note[]): Promise<void> {
    await request(this.store('readwrite').put(notes, id));
  }

  async delete(id: string): Promise<void> {
    await request(this.store('readwrite').delete(id));
  }
}
