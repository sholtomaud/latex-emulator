import type { Reading, ReadingStore } from '../quality/readings.ts';

/**
 * What the model checks read in each document (ADR 0063), in a small
 * database of its own. It holds quotes from the text, so it goes when the
 * document does. Left out of backups: checking again makes it again.
 */

const DB_NAME = 'latex-emulator-readings';
const STORE = 'readings';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

interface ReadingsRecord {
  documentId: string;
  readings: Reading[];
}

export class IndexedDbReadings implements ReadingStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbReadings> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: 'documentId' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbReadings(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  async get(documentId: string): Promise<Reading[] | undefined> {
    const r = (await request(this.store('readonly').get(documentId))) as
      ReadingsRecord | undefined;
    return r?.readings;
  }

  async put(documentId: string, readings: Reading[]): Promise<void> {
    await request(this.store('readwrite').put({ documentId, readings }));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }
}
