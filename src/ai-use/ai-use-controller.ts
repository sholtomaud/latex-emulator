/**
 * The open document's AI-use record (ADR 0040): which blocks of its text
 * the assistant wrote, following every edit, undo and saved version.
 * Storage, ids and the clock are passed in, so this is tested in Node;
 * ai-use-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import type { TextEdit } from '../changes/changes.ts';
import { singleEdit } from '../changes/changes-controller.ts';
import { applyBlockEdits, parseAiUseRecord } from './provenance.ts';
import type {
  AiBlock,
  AiSource,
  AiUseRecord,
  Clip,
  Mark,
  Offered,
  VersionUse,
} from './provenance.ts';

export interface AiUseStore {
  get(documentId: string): Promise<unknown>;
  put(record: AiUseRecord): Promise<void>;
  delete(documentId: string): Promise<void>;
  all(): Promise<AiUseRecord[]>;
}

export class MemoryAiUse implements AiUseStore {
  private map = new Map<string, AiUseRecord>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(record: AiUseRecord) {
    this.map.set(record.documentId, record);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
  async all() {
    return [...this.map.values()];
  }
}

export interface AiUseDeps {
  store: AiUseStore;
  newId: () => string;
  now: () => number;
}

export interface AiUseState {
  documentId: string | null;
  /** The text the blocks' ranges are in. */
  source: string;
  /** When recording began for this document. */
  since: number;
  blocks: AiBlock[];
}

/** What an edit typed or pasted by the author may really be. */
export interface EditHints {
  /** The model whose inline suggestion this edit to `source` accepts. */
  suggested?: (edit: TextEdit, source: string) => AiSource | null;
  /** What the chat has said, for text copied from it. */
  offered?: () => Offered[];
}

const SAVE_DELAY = 500;
const MAX_HISTORY = 2000;

type Spans = VersionUse['spans'];
const spansOf = (blocks: AiBlock[]): Spans =>
  Object.fromEntries(blocks.map((b) => [b.id, b.spans]));

export class AiUseController {
  readonly store = new Store<AiUseState>({
    documentId: null,
    source: '',
    since: 0,
    blocks: [],
  });
  private deps: AiUseDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The document whose record has been read, so saving can't erase it. */
  private loaded: string | null = null;
  private updatedAt = 0;
  private versions: VersionUse[] = [];
  /** The ranges at each version of the editor's text, for undo and redo. */
  private history = new Map<number, Spans>();
  private clips: Clip[] = [];
  /** Whose the edit being made by `record` is. */
  private making: { by: AiSource | null; via: Mark['via'] } | null = null;

  constructor(deps: AiUseDeps) {
    this.deps = deps;
  }

  async openDocument(documentId: string, source: string): Promise<void> {
    const saved = this.flush();
    this.loaded = null;
    this.history.clear();
    this.clips = [];
    this.versions = [];
    this.updatedAt = this.deps.now();
    this.store.setState({
      documentId,
      source,
      since: this.updatedAt,
      blocks: [],
    });
    await saved;
    const record = parseAiUseRecord(await this.deps.store.get(documentId));
    const state = this.store.getState();
    if (state.documentId !== documentId) return;
    this.loaded = documentId;
    if (record) {
      this.versions = record.versions;
      if (!state.blocks.length) this.updatedAt = record.updatedAt;
      this.store.setState({
        since: record.since,
        blocks: [
          ...this.moveTo(record.blocks, record.source, state.source),
          ...state.blocks,
        ],
      });
    }
    await this.flush();
  }

  /** Make an edit that puts the assistant's text in the document. */
  record<T>(what: { by: AiSource | null; via: Mark['via'] }, make: () => T): T {
    this.making = what;
    try {
      return make();
    } finally {
      this.making = null;
    }
  }

  /** Edits made in the editor, as ChangesController.applyEdits takes them. */
  applyEdits(
    edits: TextEdit[],
    source: string,
    editor: { version: number; undoing: boolean },
    hints: EditHints = {}
  ) {
    const state = this.store.getState();
    const back = editor.undoing && this.history.get(editor.version);
    let blocks: AiBlock[];
    if (back)
      blocks = state.blocks.map((b) => ({ ...b, spans: back[b.id] ?? [] }));
    else {
      let what = this.making;
      if (!what && !editor.undoing && edits.length === 1) {
        const by = hints.suggested?.(edits[0], state.source);
        if (by) what = { by, via: 'suggestion' };
      }
      const newMark = () => ({ id: this.deps.newId(), at: this.deps.now() });
      blocks = applyBlockEdits(state.blocks, state.source, edits, {
        mark: what && { ...newMark(), ...what },
        clips: this.clips,
        offered: editor.undoing ? undefined : hints.offered,
        newMark,
      });
    }
    this.show(blocks, source, editor.version);
  }

  /** The whole text was set outside the editor; undo can't go back past it. */
  sourceReplaced(source: string, version: number) {
    const state = this.store.getState();
    this.history.clear();
    this.show(this.moveTo(state.blocks, state.source, source), source, version);
  }

  /** A version of the open document was saved, with this text. */
  async versionSaved(id: string, text: string): Promise<void> {
    const { documentId, source, blocks } = this.store.getState();
    if (this.loaded !== documentId || this.versions.some((v) => v.id === id))
      return;
    this.versions = [
      ...this.versions,
      { id, spans: spansOf(this.moveTo(blocks, source, text)) },
    ];
    this.updatedAt = this.deps.now();
    await this.flush();
  }

  /**
   * The blocks accepted by a saved version, with their ranges in its text;
   * null when it was saved without a record.
   */
  versionUse(id: string): AiBlock[] | null {
    const v = this.versions.find((x) => x.id === id);
    if (!v) return null;
    return this.store
      .getState()
      .blocks.filter((b) => v.spans[b.id])
      .map((b) => ({ ...b, spans: v.spans[b.id] }));
  }

  /** Save now (a pending save after typing, or before switching). */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { documentId, source, since, blocks } = this.store.getState();
    if (!documentId || this.loaded !== documentId) return;
    await this.deps.store.put({
      documentId,
      source: blocks.length ? source : '',
      since,
      updatedAt: this.updatedAt,
      blocks,
      versions: this.versions,
    });
  }

  /** Its record is about to be replaced (a restore): save nothing over it. */
  release(documentId: string) {
    if (this.loaded === documentId) this.loaded = null;
  }

  async forget(documentId: string): Promise<void> {
    this.release(documentId);
    await this.deps.store.delete(documentId);
  }

  /** The blocks where their text is after a change made elsewhere. */
  private moveTo(blocks: AiBlock[], from: string, to: string): AiBlock[] {
    return from === to || !blocks.length
      ? blocks
      : applyBlockEdits(blocks, from, [singleEdit(from, to)], {
          mark: null,
          clips: [],
          newMark: () => ({ id: this.deps.newId(), at: this.deps.now() }),
        });
  }

  private show(blocks: AiBlock[], source: string, version: number) {
    this.history.delete(version);
    this.history.set(version, spansOf(blocks));
    if (this.history.size > MAX_HISTORY)
      this.history.delete(this.history.keys().next().value!);
    this.store.setState({ blocks, source });
    // Nothing recorded: nothing to save as the author types.
    if (!blocks.length) return;
    this.updatedAt = this.deps.now();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY);
    (this.timer as { unref?: () => void }).unref?.();
  }
}
