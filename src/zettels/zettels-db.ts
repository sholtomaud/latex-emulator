import type { ZettelLink } from './links.ts';
import type { LinkStore } from './zettels-controller.ts';

/**
 * Which paragraphs draw on which zettels, per document (ADR 0070), in a
 * database of their own.
 */

const DB_NAME = 'latex-emulator-zettels';
const LINKS = 'links';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbLinks implements LinkStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbLinks> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(LINKS);
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbLinks(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(LINKS, mode).objectStore(LINKS);
  }

  get(documentId: string): Promise<unknown> {
    return request(this.store('readonly').get(documentId));
  }

  async put(documentId: string, links: ZettelLink[]): Promise<void> {
    await request(this.store('readwrite').put(links, documentId));
  }

  async delete(documentId: string): Promise<void> {
    await request(this.store('readwrite').delete(documentId));
  }
}
