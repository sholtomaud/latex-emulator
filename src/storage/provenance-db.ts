import type { ProvenanceStore } from '../provenance/provenance-records.ts';
import type { ProvenanceRecord } from '../provenance/record.ts';

/**
 * Each document's timestamps and deposits (ADR 0060), in a small database
 * of their own like its comments. Workspace backups include it (ADR 0019).
 */

const DB_NAME = 'latex-emulator-provenance';
const STORE = 'records';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbProvenance implements ProvenanceStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbProvenance> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'documentId' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbProvenance(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  get(documentId: string): Promise<unknown> {
    return request(this.store('readonly').get(documentId));
  }

  async put(record: ProvenanceRecord): Promise<void> {
    await request(this.store('readwrite').put(record));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }

  /** Every document’s record, for a backup. */
  async all(): Promise<ProvenanceRecord[]> {
    return (await request(
      this.store('readonly').getAll()
    )) as ProvenanceRecord[];
  }
}
