import type { Agent, AgentCall, AgentStore } from '../commands/agents.ts';

/**
 * Outside agents (ADR 0054): what each may do with each document, and the
 * calls they made, in a small database of its own like the comments. Never
 * in backups: a restore must not give an agent access to a document, and
 * the log quotes the text.
 */

const DB_NAME = 'latex-emulator-agents';
const AGENTS = 'agents';
const CALLS = 'calls';

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IndexedDbAgents implements AgentStore {
  private db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(): Promise<IndexedDbAgents> {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(AGENTS, { keyPath: 'id' });
      req.result
        .createObjectStore(CALLS, { keyPath: 'id' })
        .createIndex('documentId', 'documentId');
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new IndexedDbAgents(db);
  }

  private store(name: string, mode: IDBTransactionMode) {
    return this.db.transaction(name, mode).objectStore(name);
  }

  agents(): Promise<Agent[]> {
    return request(this.store(AGENTS, 'readonly').getAll());
  }

  async putAgent(agent: Agent): Promise<void> {
    await request(this.store(AGENTS, 'readwrite').put(agent));
  }

  async deleteAgent(id: string): Promise<void> {
    await request(this.store(AGENTS, 'readwrite').delete(id));
  }

  calls(documentId: string): Promise<AgentCall[]> {
    return request(
      this.store(CALLS, 'readonly').index('documentId').getAll(documentId)
    );
  }

  async addCall(call: AgentCall): Promise<void> {
    await request(this.store(CALLS, 'readwrite').put(call));
  }

  async deleteCalls(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const store = this.store(CALLS, 'readwrite');
    await Promise.all(ids.map((id) => request(store.delete(id))));
  }
}
