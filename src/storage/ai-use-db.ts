import type { AiUseStore } from '../ai-use/ai-use-controller.ts';
import type { AiUseRecord } from '../ai-use/provenance.ts';

/**
 * Each document's AI-use record (ADR 0040), in a small database of its
 * own like the tracked changes. Workspace backups include it (ADR 0019).
 */

const DB_NAME = 'latex-emulator-ai-use';
const STORE = 'records';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbAiUse implements AiUseStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbAiUse> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'documentId' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbAiUse(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  get(documentId: string): Promise<unknown> {
    return request(this.store('readonly').get(documentId));
  }

  async put(record: AiUseRecord): Promise<void> {
    await request(this.store('readwrite').put(record));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }

  /** Every document’s record, for a backup. */
  async all(): Promise<AiUseRecord[]> {
    return (await request(this.store('readonly').getAll())) as AiUseRecord[];
  }
}
