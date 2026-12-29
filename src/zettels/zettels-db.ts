import type { ZettelLink } from './links.ts';
import type { DoneStore } from './backfill.ts';
import type { LinkStore } from './zettels-controller.ts';

/**
 * Which paragraphs draw on which zettels, per document, and the works a
 * model has drafted zettels for (ADR 0070), in a database of their own.
 */

const DB_NAME = 'latex-emulator-zettels';
const LINKS = 'links';
/** Since version 2: the keys of the works drafted for. */
const DRAFTED = 'drafted';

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
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      for (const name of [LINKS, DRAFTED])
        if (!req.result.objectStoreNames.contains(name))
          req.result.createObjectStore(name);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbLinks(db);
  }

  private store(mode: IDBTransactionMode, name = LINKS) {
    return this.db.transaction(name, mode).objectStore(name);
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

  readonly done: DoneStore = {
    all: async () =>
      (await request(this.store('readonly', DRAFTED).getAllKeys())).map(String),
    add: async (key) => {
      await request(this.store('readwrite', DRAFTED).put(Date.now(), key));
    },
  };
}
