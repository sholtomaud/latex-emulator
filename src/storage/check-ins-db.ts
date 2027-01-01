import type { CheckInMemory } from '../check-in/check-in-service.ts';
import type { CheckInRecord } from '../check-in/check-in-controller.ts';
import type { Visits } from '../check-in/visits.ts';

/**
 * How each document was tracking, and the last check-in's answer (ADR 0096),
 * in a database of their own like the chats. Counts, headings and
 * fingerprints, never the text; left out of backups, since losing them only
 * means starting to compare again.
 */

const DB_NAME = 'latex-emulator-check-ins';
const RECORDS = 'records';
const VISITS = 'visits';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbCheckIns implements CheckInMemory {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbCheckIns> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(RECORDS);
      req.result.createObjectStore(VISITS);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbCheckIns(db);
  }

  private store(name: string, mode: IDBTransactionMode) {
    return this.db.transaction(name, mode).objectStore(name);
  }

  async get(id: string): Promise<CheckInRecord | undefined> {
    return request(this.store(RECORDS, 'readonly').get(id));
  }

  async put(id: string, record: CheckInRecord): Promise<void> {
    await request(this.store(RECORDS, 'readwrite').put(record, id));
  }

  async visits(id: string): Promise<Visits | undefined> {
    return request(this.store(VISITS, 'readonly').get(id));
  }

  async putVisits(id: string, visits: Visits): Promise<void> {
    await request(this.store(VISITS, 'readwrite').put(visits, id));
  }

  async forget(id: string): Promise<void> {
    await request(this.store(RECORDS, 'readwrite').delete(id));
    await request(this.store(VISITS, 'readwrite').delete(id));
  }
}
