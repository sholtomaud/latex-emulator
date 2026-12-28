import type { IndexStore } from '../literature/recall/paper-index.ts';
import type { IndexedPaper } from '../literature/recall/recall.ts';

/**
 * The index of the author's papers (ADR 0057), in a small database of its
 * own like the chats. Left out of backups: it is made again from the
 * library and Zotero.
 */

const DB_NAME = 'latex-emulator-literature';
const STORE = 'papers';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbPapers implements IndexStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbPapers> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'key' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbPapers(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  all(): Promise<IndexedPaper[]> {
    return request(this.store('readonly').getAll());
  }

  async put(paper: IndexedPaper): Promise<void> {
    await request(this.store('readwrite').put(paper));
  }

  async delete(key: string): Promise<void> {
    await request(this.store('readwrite').delete(key));
  }
}
