import type { ExportedDocument } from '../docx/word-import.ts';

/**
 * What each Word download held (ADR 0045), to compare the co-author's copy
 * with when it comes back. The file itself carries only the export's id: the
 * LaTeX, comments and all, stays here.
 */

export interface WordExport extends ExportedDocument {
  id: string;
  documentId: string;
  at: number;
}

const DB_NAME = 'latex-emulator-word-exports';
const STORE = 'exports';
/** Exports kept for a document; older ones go. */
const KEPT = 10;

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class WordExports {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<WordExports> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result
        .createObjectStore(STORE, { keyPath: 'id' })
        .createIndex('documentId', 'documentId');
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new WordExports(db);
  }

  private store(mode: IDBTransactionMode) {
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  get(id: string): Promise<WordExport | undefined> {
    return request(this.store('readonly').get(id));
  }

  /** Keep this one, and drop what is old or of a document that is gone. */
  async put(record: WordExport, documentIds: string[]): Promise<void> {
    await request(this.store('readwrite').put(record));
    const all: WordExport[] = await request(this.store('readonly').getAll());
    const mine = all
      .filter((e) => e.documentId === record.documentId)
      .sort((a, b) => b.at - a.at);
    for (const e of all)
      if (!documentIds.includes(e.documentId) || mine.indexOf(e) >= KEPT)
        await request(this.store('readwrite').delete(e.id));
  }
}
