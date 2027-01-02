import type { Revision } from '../sync/content.ts';
import type { PairedDevice } from '../sync/pairing.ts';
import type { SyncState, SyncStore } from '../sync/replica.ts';

/**
 * What pairing keeps (ADR 0103), in a database of its own: the devices,
 * each with a secret the browser won't read out, and the history documents
 * are merged with. Backups leave it out: another browser is another device.
 */

const DB_NAME = 'latex-emulator-sync';
const [DOCS, META, DEVICES, DELETED] = ['docs', 'meta', 'devices', 'deleted'];

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class SyncDb implements SyncStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<SyncDb> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(DOCS);
      req.result.createObjectStore(META);
      req.result.createObjectStore(DEVICES, { keyPath: 'id' });
      req.result.createObjectStore(DELETED);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new SyncDb(db);
  }

  private store(name: string, mode: IDBTransactionMode = 'readonly') {
    return this.db.transaction(name, mode).objectStore(name);
  }

  async load(): Promise<SyncState | null> {
    const rest = (await request(this.store(META).get('state'))) as
      Omit<SyncState, 'revisions'> | undefined;
    if (!rest) return null;
    const docs = (await request(this.store(DOCS).getAll())) as Revision[][];
    return { ...rest, revisions: docs.flat() };
  }

  /** In one transaction, so a head never lacks its revision. */
  async save(
    doc: string | null,
    revisions: Revision[],
    rest: Omit<SyncState, 'revisions'>
  ): Promise<void> {
    const tx = this.db.transaction([DOCS, META], 'readwrite');
    if (doc !== null) tx.objectStore(DOCS).put(revisions, doc);
    tx.objectStore(META).put(rest, 'state');
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  /** This device's own id. */
  async myId(): Promise<string> {
    const id = (await request(this.store(META).get('id'))) as
      string | undefined;
    if (id) return id;
    const fresh = crypto.randomUUID();
    await request(this.store(META, 'readwrite').put(fresh, 'id'));
    return fresh;
  }

  async devices(): Promise<PairedDevice[]> {
    return (await request(this.store(DEVICES).getAll())) as PairedDevice[];
  }
  async putDevice(device: PairedDevice): Promise<void> {
    await request(this.store(DEVICES, 'readwrite').put(device));
  }
  async removeDevice(id: string): Promise<void> {
    await request(this.store(DEVICES, 'readwrite').delete(id));
  }

  /** Documents the author deleted, until the other devices are told. */
  async noteDeleted(doc: string): Promise<void> {
    await request(this.store(DELETED, 'readwrite').put(true, doc));
  }
  async deletedDocs(): Promise<string[]> {
    return (await request(this.store(DELETED).getAllKeys())) as string[];
  }
  async clearDeleted(doc: string): Promise<void> {
    await request(this.store(DELETED, 'readwrite').delete(doc));
  }
}
