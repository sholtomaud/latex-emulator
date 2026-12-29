import type { CareerStore } from '../career/papers.ts';

/**
 * Where each paper is (ADR 0062), in a small database of its own. Workspace
 * backups include it (ADR 0019).
 */

const DB_NAME = 'latex-emulator-career';
const STORE = 'records';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbCareer implements CareerStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbCareer> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbCareer(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  async put(id: string, value: unknown): Promise<void> {
    await request(this.store('readwrite').put({ id, value }));
  }

  async delete(id: string): Promise<void> {
    await request(this.store('readwrite').delete(id));
  }

  async all(): Promise<{ id: string; value: unknown }[]> {
    return (await request(this.store('readonly').getAll())) as {
      id: string;
      value: unknown;
    }[];
  }
}
