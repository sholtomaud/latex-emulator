/**
 * A paper's communication kit (ADR 0062): the drafts, kept as the author
 * edits them, and the one being written. Pure: storage, the document and
 * the model are passed in.
 */
import { Store } from '../core/store.ts';
import type { ProvenanceRecord } from '../provenance/record.ts';
import { itemAddress } from '../archive/item.ts';
import { OUTREACH_SYSTEM, outreachMessage, pieceText } from './draft.ts';
import type { KitRecord, KitStore } from './kit-store.ts';
import { pieceOf } from './pieces.ts';
import type { PieceId } from './pieces.ts';

/**
 * Where to send readers: the article, else the last published deposit, else
 * the copy at the Internet Archive, else ''.
 */
export function paperLink(record: ProvenanceRecord | null): string {
  const doi = record?.details?.articleDoi;
  if (doi) return `https://doi.org/${doi}`;
  const versions = Object.values(record?.versions ?? {});
  const deposit = versions
    .flatMap((v) => v.deposit ?? [])
    .filter((d) => d.published && !d.sandbox && d.doi)
    .sort((a, b) => b.at - a.at)[0];
  // The paper's own DOI, which leads to its latest version.
  if (deposit) return `https://doi.org/${deposit.conceptDoi || deposit.doi}`;
  const item = versions
    .flatMap((v) => v.archive ?? [])
    .sort((a, b) => b.at - a.at)[0];
  return item ? itemAddress(item.id) : '';
}

export interface KitDeps {
  kits: KitStore;
  now: () => number;
  source: () => string;
  link: () => string;
  /** Why the assistant can't be asked now; null when it can. */
  problem: () => string | null;
  ask: (
    system: string,
    message: string,
    signal: AbortSignal
  ) => Promise<string>;
}

export interface KitState {
  kit: KitRecord | null;
  drafting: PieceId | null;
  problem: string;
}

export class Kit {
  readonly store = new Store<KitState>({
    kit: null,
    drafting: null,
    problem: '',
  });
  private deps: KitDeps;
  private asking: AbortController | null = null;

  constructor(deps: KitDeps) {
    this.deps = deps;
    // A backup was restored over the kit that is open.
    deps.kits.restored = (kit) => {
      if (this.store.getState().kit?.documentId === kit.documentId)
        this.store.setState({ kit });
    };
  }

  async open(documentId: string): Promise<void> {
    if (this.store.getState().kit?.documentId === documentId) {
      this.store.setState({ problem: '' });
      return;
    }
    this.stop();
    const kit = await this.deps.kits.get(documentId);
    this.store.setState({
      kit: kit ?? { documentId, notes: '', pieces: {}, updatedAt: 0 },
      problem: '',
    });
  }

  /** The author edited a draft, or wrote one. */
  edit(id: PieceId, text: string): Promise<void> {
    return this.change((k) => ({
      ...k,
      pieces: { ...k.pieces, [id]: { ...k.pieces[id], text } },
    }));
  }

  setNotes(notes: string): Promise<void> {
    return this.change((k) => ({ ...k, notes }));
  }

  /** Have the assistant write a piece; the text it replaces is kept. */
  async draft(id: PieceId): Promise<void> {
    const { kit } = this.store.getState();
    if (!kit) return;
    const problem = this.deps.problem();
    if (problem) return this.store.setState({ problem });
    this.stop();
    const asking = (this.asking = new AbortController());
    this.store.setState({ drafting: id, problem: '' });
    try {
      const text = pieceText(
        await this.deps.ask(
          OUTREACH_SYSTEM,
          outreachMessage(pieceOf(id), this.deps.source(), kit.notes),
          asking.signal
        ),
        this.deps.link()
      );
      if (asking.signal.aborted) return;
      if (!text) throw new Error('The assistant sent nothing.');
      await this.change((k) => {
        const before = k.pieces[id]?.text;
        return {
          ...k,
          pieces: {
            ...k.pieces,
            [id]: { text, ...(before ? { before } : {}) },
          },
        };
      });
    } catch (e) {
      if (!asking.signal.aborted)
        this.store.setState({
          problem: e instanceof Error ? e.message : String(e),
        });
    } finally {
      if (this.asking === asking) {
        this.asking = null;
        this.store.setState({ drafting: null });
      }
    }
  }

  /** Swap a draft with the text it replaced. */
  swap(id: PieceId): Promise<void> {
    return this.change((k) => {
      const piece = k.pieces[id];
      return piece?.before === undefined
        ? k
        : {
            ...k,
            pieces: {
              ...k.pieces,
              [id]: { text: piece.before, before: piece.text },
            },
          };
    });
  }

  stop() {
    this.asking?.abort();
    this.asking = null;
    if (this.store.getState().drafting) this.store.setState({ drafting: null });
  }

  private change(edit: (k: KitRecord) => KitRecord): Promise<void> {
    const { kit } = this.store.getState();
    if (!kit) return Promise.resolve();
    const next = { ...edit(kit), updatedAt: this.deps.now() };
    this.store.setState({ kit: next });
    return this.deps.kits.put(next);
  }
}
