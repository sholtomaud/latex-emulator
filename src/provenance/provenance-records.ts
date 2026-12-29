/**
 * The open document's provenance record (ADR 0060), read when the document
 * opens and saved after every change. Storage is passed in.
 */
import { Store } from '../core/store.ts';
import type { Details } from './details.ts';
import { parseProvenance, stampProof } from './record.ts';
import type { ProvenanceRecord, StampProof, VersionProof } from './record.ts';

export interface ProvenanceStore {
  get(documentId: string): Promise<unknown>;
  put(record: ProvenanceRecord): Promise<void>;
  delete(documentId: string): Promise<void>;
  all(): Promise<ProvenanceRecord[]>;
}

export class MemoryProvenance implements ProvenanceStore {
  private map = new Map<string, ProvenanceRecord>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(record: ProvenanceRecord) {
    this.map.set(record.documentId, record);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
  async all() {
    return [...this.map.values()];
  }
}

export class ProvenanceRecords {
  readonly store = new Store<{ record: ProvenanceRecord | null }>({
    record: null,
  });
  private db: ProvenanceStore;
  private now: () => number;
  /** The document asked for last; a slower read of another is dropped. */
  private wanted: string | null = null;
  /** Changes are made one after another, so none overwrites another. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(db: ProvenanceStore, now: () => number) {
    this.db = db;
    this.now = now;
  }

  async open(documentId: string): Promise<void> {
    this.wanted = documentId;
    const record = await this.read(documentId);
    if (this.wanted === documentId) this.store.setState({ record });
  }

  async read(documentId: string): Promise<ProvenanceRecord> {
    return (
      parseProvenance(await this.db.get(documentId).catch(() => null)) ?? {
        documentId,
        versions: {},
        updatedAt: 0,
      }
    );
  }

  /** Whichever document is open by then: a deposit takes a while. */
  setProof(
    documentId: string,
    versionId: string,
    proof: Partial<VersionProof>
  ): Promise<void> {
    return this.change(documentId, (r) => ({
      ...r,
      versions: {
        ...r.versions,
        [versionId]: { ...r.versions[versionId], ...proof },
      },
    }));
  }

  setDetails(documentId: string, details: Details): Promise<void> {
    return this.change(documentId, (r) => ({ ...r, details }));
  }

  /** What to print on a version of this document. */
  async stamp(documentId: string, versionId: string): Promise<StampProof> {
    await this.queue.catch(() => {});
    return stampProof((await this.read(documentId)).versions[versionId]);
  }

  async forget(documentId: string): Promise<void> {
    await this.db.delete(documentId);
  }

  /** Every document with something to keep, for a backup. */
  async all(): Promise<ProvenanceRecord[]> {
    await this.queue.catch(() => {});
    return (await this.db.all()).filter(
      (r) => r.details || Object.keys(r.versions).length
    );
  }

  /** A record from a backup. */
  async restore(record: ProvenanceRecord): Promise<void> {
    await this.db.put(record);
    if (this.wanted === record.documentId) this.store.setState({ record });
  }

  private change(
    documentId: string,
    edit: (r: ProvenanceRecord) => ProvenanceRecord
  ): Promise<void> {
    const next = this.queue
      .catch(() => {})
      .then(async () => {
        const record = {
          ...edit(await this.read(documentId)),
          updatedAt: this.now(),
        };
        await this.db.put(record);
        if (this.wanted === documentId) this.store.setState({ record });
      });
    this.queue = next;
    return next;
  }
}
