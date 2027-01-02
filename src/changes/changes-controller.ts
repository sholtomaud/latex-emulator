/**
 * The open document's tracked changes (ADR 0035): recording edits while
 * tracking is on, suggestions, accepting and rejecting, and undo. Storage,
 * ids, the clock and the editor are passed in, so this is tested in Node;
 * changes-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import type { Role } from '../assistant/roles.ts';
import type { Author } from '../comments/threads.ts';
import { diffWords } from './diff.ts';
import {
  applyEdits,
  before,
  groupChanges,
  parseChangeRecord,
  rejectChanges,
  replaceText,
} from './changes.ts';
import type { By, Change, ChangeRecord, TextEdit } from './changes.ts';

export interface ChangeStore {
  get(documentId: string): Promise<unknown>;
  put(record: ChangeRecord): Promise<void>;
  delete(documentId: string): Promise<void>;
  all(): Promise<ChangeRecord[]>;
}

export class MemoryChanges implements ChangeStore {
  private map = new Map<string, ChangeRecord>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(record: ChangeRecord) {
    this.map.set(record.documentId, record);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
  async all() {
    return [...this.map.values()];
  }
}

export interface ChangesDeps {
  store: ChangeStore;
  newId: () => string;
  now: () => number;
  /**
   * Make these edits in the editor as one undo step; false if it can't. The
   * editor reports them back through applyEdits before this returns.
   */
  edit: (edits: TextEdit[]) => boolean;
}

export interface ChangesState {
  documentId: string | null;
  /** The text the changes are in. */
  source: string;
  /** Edits are being recorded. */
  tracking: boolean;
  changes: Change[];
  /** The group to show (picked in the editor, or just suggested). */
  focus: string | null;
}

export interface Suggestion extends TextEdit {
  author: Author;
  role?: Role;
  /** Why, shown with the change. */
  note?: string;
}

/** Saving after typing waits this long for a pause. */
const SAVE_DELAY = 500;
/** How many of the editor's versions undo can bring changes back for. */
const MAX_HISTORY = 2000;

/** The one edit that turns `a` into `b`. */
export function singleEdit(a: string, b: string): TextEdit {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a[start] === b[start]) start++;
  let tail = 0;
  while (tail < max - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  return { start, end: a.length - tail, text: b.slice(start, b.length - tail) };
}

export class ChangesController {
  readonly store = new Store<ChangesState>({
    documentId: null,
    source: '',
    tracking: false,
    changes: [],
    focus: null,
  });
  private deps: ChangesDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The document whose record has been read, so saving can't erase it. */
  private loaded: string | null = null;
  /** There is a record to update even when nothing is left to keep. */
  private stored = false;
  private updatedAt = 0;
  /** The changes at each version of the editor's text, for undo and redo. */
  private history = new Map<number, Change[]>();
  private version: number | null = null;
  /** What the edit being made by this controller means. */
  private making: { by: By | null } | { changes: Change[] } | null = null;

  constructor(deps: ChangesDeps) {
    this.deps = deps;
  }

  async openDocument(documentId: string, source: string): Promise<void> {
    const saved = this.flush();
    this.loaded = null;
    this.stored = false;
    this.updatedAt = 0;
    this.history.clear();
    this.store.setState({
      documentId,
      source,
      tracking: false,
      changes: [],
      focus: null,
    });
    await saved;
    const record = parseChangeRecord(await this.deps.store.get(documentId));
    const state = this.store.getState();
    if (state.documentId !== documentId) return;
    this.loaded = documentId;
    this.stored = record !== null;
    if (!record) return;
    this.updatedAt = record.updatedAt;
    this.show(
      record.source === state.source
        ? record.changes
        : applyEdits(
            record.changes,
            record.source,
            [singleEdit(record.source, state.source)],
            null
          ),
      { tracking: record.tracking }
    );
  }

  async setTracking(tracking: boolean): Promise<void> {
    this.touch();
    this.store.setState({ tracking });
    await this.flush();
  }

  /**
   * Edits made in the editor, in the old text's offsets, the text after
   * them, and the editor's version of that text (undo returns to an earlier
   * one, and to the changes as they were then).
   */
  applyEdits(
    edits: TextEdit[],
    source: string,
    editor: { version: number; undoing: boolean }
  ) {
    const state = this.store.getState();
    const { making } = this;
    const back = editor.undoing && this.history.get(editor.version);
    let changes: Change[];
    if (back) changes = back;
    else if (making && 'changes' in making) changes = making.changes;
    else {
      const by = making
        ? making.by
        : state.tracking
          ? this.by({ author: 'you' })
          : null;
      changes = applyEdits(state.changes, state.source, edits, by);
    }
    this.version = editor.version;
    if (changes.length || state.changes.length) this.touch();
    this.show(changes, { source });
    this.saveLater();
  }

  /** The whole text was set outside the editor; undo can't go back past it. */
  sourceReplaced(source: string, version: number) {
    const state = this.store.getState();
    this.history.clear();
    this.version = version;
    this.show(
      state.source === source
        ? state.changes
        : applyEdits(
            state.changes,
            state.source,
            [singleEdit(state.source, source)],
            null
          ),
      { source }
    );
    this.saveLater();
  }

  /**
   * Make an edit that waits to be accepted, whether or not tracking is on.
   * False if it couldn't be made or changes nothing.
   */
  suggest(s: Suggestion): boolean {
    return this.make(s, this.by(s, this.deps.newId()));
  }

  /** From a suggestion's first change to its last: the text, and as it was. */
  passage(
    group: string
  ): { start: number; end: number; was: string; now: string } | null {
    const { source, changes } = this.store.getState();
    const own = changes.filter((c) => c.group === group);
    if (!own.length) return null;
    const { start } = own[0];
    const { end } = own.at(-1)!;
    return {
      start,
      end,
      was: before(source, own, start, end),
      now: source.slice(start, end),
    };
  }

  /**
   * Put other text in the place of a waiting suggestion's (ADR 0092): it
   * goes on waiting, with what was there before it. Why it can't be, or null.
   */
  revise(group: string, text: string, note: string): string | null {
    const passage = this.passage(group);
    if (!passage) return 'That change has been accepted or rejected.';
    if (text === passage.now) return 'That is already its text.';
    if (text === passage.was)
      return 'That is the text from before the change: the author can reject it.';
    const { source, changes } = this.store.getState();
    const edits = diffWords(passage.now, text).map((h) => ({
      start: passage.start + h.start,
      end: passage.start + h.end,
      text: h.text,
    }));
    const role = changes.find((c) => c.group === group)?.role;
    const by = this.by({ author: 'assistant', role, note }, group);
    const revised = applyEdits(changes, source, edits, by).map((c) =>
      c.group === group && note ? { ...c, note } : c
    );
    if (!this.run(edits, { changes: revised }))
      return 'The document can’t be edited now.';
    this.focus(group);
    return null;
  }

  /** The open document's changes have been read from storage. */
  isLoaded(): boolean {
    return this.loaded !== null;
  }

  /** Make an edit the user has approved: recorded only while tracking. */
  edit(s: Suggestion): boolean {
    const { tracking } = this.store.getState();
    return this.make(s, tracking ? this.by(s, this.deps.newId()) : null);
  }

  /**
   * Changes a co-author made elsewhere (ADR 0045): each one waits to be
   * accepted, all in one undo step. They don't overlap, and are in the
   * text's offsets. False if they couldn't be made.
   */
  importChanges(
    items: { edits: TextEdit[]; name: string; at: number }[]
  ): boolean {
    const state = this.store.getState();
    const all = items
      .flatMap((item) => {
        const by: By = {
          author: 'reviewer',
          name: item.name,
          at: item.at,
          newId: this.deps.newId,
          group: this.deps.newId(),
        };
        return item.edits.map((edit) => ({ edit, by }));
      })
      .sort((a, b) => b.edit.start - a.edit.start);
    let { changes, source } = state;
    for (const { edit, by } of all) {
      changes = applyEdits(changes, source, [edit], by);
      source = replaceText(source, [edit]);
    }
    return (
      all.length > 0 &&
      this.run(
        all.map(({ edit }) => edit),
        { changes }
      )
    );
  }

  /**
   * Another device's work on the document (ADR 0103): its edits, none of
   * them recorded, and the changes as they are after them. False if the
   * edits couldn't be made.
   */
  merge(edits: TextEdit[], changes: Change[]): boolean {
    if (edits.length) return this.run(edits, { changes });
    this.touch();
    this.show(changes);
    return true;
  }

  async accept(group: string): Promise<void> {
    await this.keep((c) => c.group !== group);
  }

  async acceptAll(): Promise<void> {
    await this.keep(() => false);
  }

  reject(group: string): boolean {
    return this.putBack((c) => c.group === group);
  }

  rejectAll(): boolean {
    return this.putBack(() => true);
  }

  focus(group: string | null) {
    if (group !== this.store.getState().focus)
      this.store.setState({ focus: group });
  }

  /** The caret is here: show the change it is in, if any. */
  caretAt(offset: number) {
    const at = this.store
      .getState()
      .changes.find((c) => c.start <= offset && offset <= c.end);
    this.focus(at?.group ?? null);
  }

  /** Save now (a pending save after typing, or before switching). */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { documentId, source, tracking, changes } = this.store.getState();
    if (!documentId || this.loaded !== documentId) return;
    if (!this.stored && !tracking && !changes.length) return;
    this.stored = true;
    await this.deps.store.put({
      documentId,
      source: changes.length ? source : '',
      tracking,
      changes,
      updatedAt: this.updatedAt,
    });
  }

  /**
   * Its record is about to be replaced (a restore): save nothing over it
   * until the document is opened again.
   */
  release(documentId: string) {
    if (this.loaded === documentId) this.loaded = null;
  }

  async forget(documentId: string): Promise<void> {
    this.release(documentId);
    await this.deps.store.delete(documentId);
  }

  private by(
    s: { author: Author; role?: Role; note?: string },
    group?: string
  ): By {
    return {
      author: s.author,
      ...(s.role ? { role: s.role } : {}),
      at: this.deps.now(),
      newId: this.deps.newId,
      ...(group ? { group } : {}),
      ...(s.note ? { note: s.note } : {}),
    };
  }

  private make(s: Suggestion, by: By | null): boolean {
    const { source } = this.store.getState();
    if (s.start < 0 || s.end < s.start || s.end > source.length) return false;
    // Word by word, so comments on the words that stay keep their place.
    const edits = diffWords(source.slice(s.start, s.end), s.text).map((h) => ({
      start: s.start + h.start,
      end: s.start + h.end,
      text: h.text,
    }));
    if (!edits.length || !this.run(edits, { by })) return false;
    if (by?.group) this.focus(by.group);
    return true;
  }

  private putBack(pick: (c: Change) => boolean): boolean {
    const { changes } = this.store.getState();
    const { edits, rest } = rejectChanges(changes, pick);
    return edits.length > 0 && this.run(edits, { changes: rest });
  }

  private run(
    edits: TextEdit[],
    meaning: NonNullable<ChangesController['making']>
  ): boolean {
    this.making = meaning;
    try {
      return this.deps.edit(edits);
    } finally {
      this.making = null;
    }
  }

  private async keep(stays: (c: Change) => boolean) {
    this.touch();
    this.show(this.store.getState().changes.filter(stays));
    await this.flush();
  }

  private show(changes: Change[], extra: Partial<ChangesState> = {}) {
    if (this.version !== null) {
      this.history.delete(this.version);
      this.history.set(this.version, changes);
      if (this.history.size > MAX_HISTORY)
        this.history.delete(this.history.keys().next().value!);
    }
    const { focus } = this.store.getState();
    this.store.setState({
      ...extra,
      changes,
      focus: groupChanges(changes).some((g) => g.id === focus) ? focus : null,
    });
  }

  private touch() {
    this.updatedAt = this.deps.now();
  }

  private saveLater() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY);
    (this.timer as { unref?: () => void }).unref?.();
  }
}
