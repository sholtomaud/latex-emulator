/** Where communication kits are kept (ADR 0062). Pure: storage is passed in. */
import type { CareerStore } from '../career/papers.ts';
import { PIECES } from './pieces.ts';
import type { PieceId } from './pieces.ts';

export interface KitRecord {
  documentId: string;
  /** Who should hear of it, in the author's words. */
  notes: string;
  pieces: Partial<Record<PieceId, { text: string; before?: string }>>;
  updatedAt: number;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseKit(v: unknown): KitRecord | null {
  if (!isObj(v) || typeof v.documentId !== 'string' || !isObj(v.pieces))
    return null;
  const pieces: KitRecord['pieces'] = {};
  for (const { id } of PIECES) {
    const piece = v.pieces[id];
    if (!isObj(piece) || typeof piece.text !== 'string') continue;
    pieces[id] = {
      text: piece.text,
      ...(typeof piece.before === 'string' ? { before: piece.before } : {}),
    };
  }
  return {
    documentId: v.documentId,
    notes: typeof v.notes === 'string' ? v.notes : '',
    pieces,
    updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : 0,
  };
}

const PREFIX = 'outreach:';

export class KitStore {
  /** Told of a kit that came from a backup. */
  restored: (kit: KitRecord) => void = () => {};
  private db: CareerStore;
  /** Saves are written one after another. */
  private saving: Promise<void> = Promise.resolve();

  constructor(db: CareerStore) {
    this.db = db;
  }

  put(kit: KitRecord): Promise<void> {
    return (this.saving = this.saving
      .catch(() => {})
      .then(() => this.db.put(PREFIX + kit.documentId, kit)));
  }

  async get(documentId: string): Promise<KitRecord | undefined> {
    return (await this.all()).find((k) => k.documentId === documentId);
  }

  /** Every document's, for a backup. */
  async all(): Promise<KitRecord[]> {
    await this.saving.catch(() => {});
    return (await this.db.all()).flatMap(({ id, value }) =>
      id.startsWith(PREFIX) ? (parseKit(value) ?? []) : []
    );
  }

  /** As it is: from a backup. */
  async restore(kit: KitRecord): Promise<void> {
    await this.put(kit);
    this.restored(kit);
  }

  /** Forget the kits of documents that aren't there any more. */
  async keepOnly(documentIds: string[]): Promise<void> {
    const have = new Set(documentIds);
    for (const { documentId } of await this.all())
      if (!have.has(documentId)) await this.db.delete(PREFIX + documentId);
  }
}
