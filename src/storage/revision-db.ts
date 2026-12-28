import type { RevisionStore } from '../revision/revision-controller.ts';
import type { RevisionRecord } from '../revision/revision.ts';

/**
 * Each document's revision (ADR 0044): the reviewers' points and replies,
 * in a small database of their own like its comments.
 */

const DB_NAME = 'latex-emulator-revisions';
const STORE = 'revisions';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbRevisions implements RevisionStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbRevisions> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'documentId' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbRevisions(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  get(documentId: string): Promise<unknown> {
    return request(this.store('readonly').get(documentId));
  }

  async put(record: RevisionRecord): Promise<void> {
    await request(this.store('readwrite').put(record));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }

  async ids(): Promise<string[]> {
    return (await request(this.store('readonly').getAllKeys())) as string[];
  }
}
