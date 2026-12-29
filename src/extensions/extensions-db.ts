import type { ExtensionStore, StoredExtension } from './controller.ts';

/**
 * The extensions the author added, and which are on (ADR 0069), in a
 * database of their own. Never in backups: a restore must not bring in
 * code, or a permission, that this browser's author didn't agree to.
 */

const DB_NAME = 'latex-emulator-extensions';
const EXTENSIONS = 'extensions';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbExtensions implements ExtensionStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbExtensions> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(EXTENSIONS, { keyPath: 'id' });
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbExtensions(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(EXTENSIONS, mode).objectStore(EXTENSIONS);
  }

  all(): Promise<StoredExtension[]> {
    return request(this.store('readonly').getAll());
  }

  async put(extension: StoredExtension): Promise<void> {
    await request(this.store('readwrite').put(extension));
  }

  async delete(id: string): Promise<void> {
    await request(this.store('readwrite').delete(id));
  }
}
