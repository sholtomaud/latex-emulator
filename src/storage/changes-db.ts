import type { ChangeStore } from '../changes/changes-controller.ts';
import type { ChangeRecord } from '../changes/changes.ts';

/**
 * Each document's tracked changes (ADR 0035), in a small database of their
 * own like its comments. Workspace backups include them (ADR 0019).
 */

const DB_NAME = 'latex-emulator-changes';
const STORE = 'changes';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbChanges implements ChangeStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbChanges> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'documentId' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbChanges(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  get(documentId: string): Promise<unknown> {
    return request(this.store('readonly').get(documentId));
  }

  async put(record: ChangeRecord): Promise<void> {
    await request(this.store('readwrite').put(record));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }

  /** Every document's changes, for a backup. */
  async all(): Promise<ChangeRecord[]> {
    return (await request(this.store('readonly').getAll())) as ChangeRecord[];
  }
}
