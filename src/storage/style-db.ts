import type { DocumentStyle, StyleRepository } from '../quality/styles.ts';
import type { StyleProfile } from '../latex/lint/style.ts';

/**
 * Style profiles, and which one each document uses (ADR 0071), in a
 * database of their own like the chats. Backups leave them out for now; a
 * profile can be exported as a file.
 */

const DB_NAME = 'latex-emulator-styles';
const PROFILES = 'profiles';
const DOCUMENTS = 'documents';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbStyles implements StyleRepository {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbStyles> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PROFILES, { keyPath: 'name' });
      req.result.createObjectStore(DOCUMENTS);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbStyles(db);
  }

  private store(name: string, mode: IDBTransactionMode) {
    return this.db.transaction(name, mode).objectStore(name);
  }

  async profiles(): Promise<unknown[]> {
    return request(this.store(PROFILES, 'readonly').getAll());
  }

  async putProfile(profile: StyleProfile): Promise<void> {
    await request(this.store(PROFILES, 'readwrite').put(profile));
  }

  async deleteProfile(name: string): Promise<void> {
    await request(this.store(PROFILES, 'readwrite').delete(name));
  }

  async document(id: string): Promise<DocumentStyle | undefined> {
    return request(this.store(DOCUMENTS, 'readonly').get(id));
  }

  async putDocument(id: string, style: DocumentStyle): Promise<void> {
    await request(this.store(DOCUMENTS, 'readwrite').put(style, id));
  }

  async deleteDocument(id: string): Promise<void> {
    await request(this.store(DOCUMENTS, 'readwrite').delete(id));
  }
}
