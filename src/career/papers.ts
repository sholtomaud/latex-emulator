/**
 * The records of every paper (ADR 0062), those of the open documents and
 * those written elsewhere, read once and saved after every change. Storage
 * is passed in.
 */
import { Store } from '../core/store.ts';
import { newPaper, parsePaper } from './submissions.ts';
import type { PaperRecord } from './submissions.ts';

/** Records by id: papers now, and what else a career needs later. */
export interface CareerStore {
  put(id: string, value: unknown): Promise<void>;
  delete(id: string): Promise<void>;
  all(): Promise<{ id: string; value: unknown }[]>;
}

export class MemoryCareer implements CareerStore {
  private map = new Map<string, unknown>();
  async put(id: string, value: unknown) {
    this.map.set(id, value);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
  async all() {
    return [...this.map].map(([id, value]) => ({ id, value }));
  }
}

const PREFIX = 'paper:';

export class Papers {
  readonly store = new Store<{ papers: Record<string, PaperRecord> }>({
    papers: {},
  });
  private db: CareerStore;
  private now: () => number;
  private loaded: Promise<void> | null = null;

  constructor(db: CareerStore, now: () => number) {
    this.db = db;
    this.now = now;
  }

  load(): Promise<void> {
    return (this.loaded ??= this.db.all().then((rows) => {
      const papers: Record<string, PaperRecord> = {};
      for (const { id, value } of rows) {
        const paper = id.startsWith(PREFIX) ? parsePaper(value) : null;
        if (paper) papers[paper.id] = paper;
      }
      this.store.setState({ papers });
    }));
  }

  /**
   * Every paper: the documents (whether or not anything is recorded for
   * them), then the papers whose document isn't here.
   */
  list(documents: { id: string; name: string }[]): PaperRecord[] {
    const { papers } = this.store.getState();
    const here = documents.map((d) => ({
      ...(papers[d.id] ?? newPaper(d.id, d.name)),
      title: d.name,
    }));
    const ids = new Set(documents.map((d) => d.id));
    return [...here, ...Object.values(papers).filter((p) => !ids.has(p.id))];
  }

  async save(paper: PaperRecord): Promise<void> {
    await this.load();
    await this.restore({ ...paper, updatedAt: this.now() });
  }

  /** As it is: from a backup. */
  async restore(paper: PaperRecord): Promise<void> {
    await this.load();
    const { papers } = this.store.getState();
    this.store.setState({ papers: { ...papers, [paper.id]: paper } });
    await this.db.put(PREFIX + paper.id, paper);
  }

  async remove(id: string): Promise<void> {
    await this.load();
    const papers = { ...this.store.getState().papers };
    delete papers[id];
    this.store.setState({ papers });
    await this.db.delete(PREFIX + id);
  }

  /** For a backup. */
  async all(): Promise<PaperRecord[]> {
    await this.load();
    return Object.values(this.store.getState().papers);
  }
}
