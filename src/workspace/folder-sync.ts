import type { Project } from './project.ts';
import { projectFiles, saveProject } from './folder-save.ts';
import type { SavedHashes } from './folder-save.ts';
import { directoryOf, permission } from './fs-access.ts';
import type { DirectoryHandle } from './fs-access.ts';
import { saveVersions } from './folder-versions.ts';
import type { FolderVersion, VersionsSaveResult } from './folder-versions.ts';

/**
 * Each document's folder on this computer (ADR 0015 phase B): pick it once,
 * save into it with a click or, when the user turns it on, after every
 * autosave. The folder handle is remembered (in IndexedDB in the browser),
 * so later saves need at most the browser's permission prompt. Pure over
 * the injected picker, link store and handles.
 */

export interface FolderLink {
  documentId: string;
  handle: DirectoryHandle;
  folderName: string;
  /** The folder it was created in, when we created it. */
  parentName: string | null;
  /** The .tex file's name in the folder, kept across renames. */
  texPath: string;
  saved: SavedHashes;
  savedAt: number | null;
  /** Save after every autosave (off by default). */
  auto: boolean;
}

export interface FolderLinkStore {
  get(documentId: string): Promise<FolderLink | undefined>;
  put(link: FolderLink): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryFolderLinks implements FolderLinkStore {
  private links = new Map<string, FolderLink>();
  async get(id: string) {
    const l = this.links.get(id);
    return l && { ...l };
  }
  async put(link: FolderLink) {
    this.links.set(link.documentId, { ...link });
  }
  async delete(id: string) {
    this.links.delete(id);
  }
}

export interface FolderState {
  /** The browser has the File System Access API. */
  supported: boolean;
  documentId: string | null;
  link: Pick<
    FolderLink,
    'folderName' | 'parentName' | 'savedAt' | 'auto'
  > | null;
  /** For the linked folder: 'prompt' after a reload until a click. */
  permission: PermissionState | null;
  /** Files changed in the folder that a save would overwrite. */
  conflicts: string[];
  status: string;
}

export interface FolderSyncOptions {
  supported: boolean;
  /** The folder picker; null when the user cancels. */
  pick: () => Promise<DirectoryHandle | null>;
  now: () => number;
  publish: (state: FolderState) => void;
  /**
   * A document's saved versions, written to `versions/` beside the working
   * files (ADR 0015 B2). Without it, only the working files are saved.
   */
  versions?: (documentId: string) => Promise<FolderVersion[]>;
}

/**
 * Why there is no "Save to folder" here. Brave is Chromium, but blocks the
 * File System Access pickers by default (brave-browser#11407); the app
 * tests for the API itself, so Brave with it turned on just works.
 */
export function unsupportedMessage(browser: { brave: boolean }): string {
  return browser.brave
    ? 'Brave blocks saving to folders by default. On desktop you can turn it on in brave://flags (search for “File System Access”), then reload. Until then, use Download .zip.'
    : 'Saving to a folder needs Chrome, Edge or Brave (with its flag on). Use Download .zip instead.';
}

const list = (items: string[]) =>
  items.length === 1
    ? items[0]
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** "version 0.1.0", "versions 0.1.0 and 0.2.0", or "12 versions". */
function versionsWritten(paths: string[]): string {
  const numbers = paths.map((p) => /-v([^/]+)\.tex$/i.exec(p)?.[1] ?? p);
  if (numbers.length > 3) return `${numbers.length} versions`;
  return `${numbers.length === 1 ? 'version' : 'versions'} ${list(numbers)}`;
}

/** Version files we found changed in the folder, and left alone. */
function versionsKept(paths: string[]): string {
  return paths.length === 1
    ? `${paths[0]} is different in the folder, so it was left as it is.`
    : `${list(paths)} are different in the folder, so they were left as they are.`;
}

export class FolderSync {
  private links: FolderLinkStore;
  private options: FolderSyncOptions;
  private documentId: string | null = null;
  private current: FolderLink | null = null;
  private state: PermissionState | null = null;
  private conflicts: string[] = [];
  private status = '';
  /** Automatic saving stops at a conflict until a save by hand works. */
  private paused = false;
  /** Bumped by every open() and link(): a slower, older open() gives way. */
  private generation = 0;
  /** The last write started: the next one waits for it. */
  private writing: Promise<unknown> = Promise.resolve();

  constructor(links: FolderLinkStore, options: FolderSyncOptions) {
    this.links = links;
    this.options = options;
  }

  async open(documentId: string): Promise<void> {
    this.documentId = documentId;
    this.current = null;
    this.state = null;
    this.conflicts = [];
    this.status = '';
    this.paused = false;
    const generation = ++this.generation;
    const link = (await this.links.get(documentId)) ?? null;
    const state = link ? await permission(link.handle, false) : null;
    // Another open() or a link() happened meanwhile: theirs is newer.
    if (generation !== this.generation) return;
    this.current = link;
    this.state = state;
    this.publish();
  }

  /**
   * Save the open document's project (a click or ⌘S: may pick and prompt).
   * True when the folder has it.
   */
  async save(
    project: Project,
    options: { overwrite?: boolean } = {}
  ): Promise<boolean> {
    const documentId = this.documentId;
    if (!this.options.supported || documentId === null) return false;
    let link = this.current;
    try {
      if (!link) {
        const parent = await this.options.pick();
        if (!parent) {
          this.publish();
          return false;
        }
        const handle = await parent.getDirectoryHandle(project.folder, {
          create: true,
        });
        link = {
          documentId,
          handle,
          folderName: handle.name,
          parentName: parent.name,
          texPath: projectFiles(project)[0].path,
          saved: {},
          savedAt: null,
          auto: false,
        };
        this.current = link;
        await this.links.put(link);
      }
      this.state = await permission(link.handle, true);
      if (this.state !== 'granted') {
        this.status = 'The browser didn’t allow saving to that folder.';
        this.publish();
        return false;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') this.publish();
      else this.fail(e);
      return false;
    }
    const written = await this.write(link, project, options.overwrite ?? false);
    if (written) this.paused = false;
    return written;
  }

  /** Whether autoSave would do anything (so callers can skip building). */
  wantsAutoSave(): boolean {
    return Boolean(
      this.current?.auto && !this.paused && !this.conflicts.length
    );
  }

  /** After an autosave: only with the user's say-so and standing permission. */
  async autoSave(project: Project): Promise<void> {
    const link = this.current;
    if (!link?.auto || this.paused || this.conflicts.length) return;
    try {
      this.state = await permission(link.handle, false);
    } catch (e) {
      return this.fail(e);
    }
    if (this.state !== 'granted') return this.publish();
    await this.write(link, project, false);
  }

  /**
   * After a version is saved or relabelled: write it to the linked folder.
   * Never prompts; without standing permission it waits for the next save.
   */
  async saveVersions(): Promise<void> {
    const link = this.current;
    if (!link || !this.options.versions) return;
    try {
      this.state = await permission(link.handle, false);
      if (this.state !== 'granted') return this.publish();
      const r = await this.writeVersions(link);
      if (!r.written.length && !r.kept.length) return;
      const notes: string[] = [];
      if (r.written.length)
        notes.push(
          `Wrote ${versionsWritten(r.written)} to ${link.folderName}/versions/.`
        );
      if (r.kept.length) notes.push(versionsKept(r.kept));
      this.status = notes.join(' ');
      this.publish();
    } catch (e) {
      this.fail(e);
    }
  }

  /** Show a message (e.g. what opening a folder did). */
  say(status: string): void {
    this.status = status;
    this.publish();
  }

  /** Drop a pending conflict, keeping the folder's copies. */
  cancel(): void {
    if (!this.conflicts.length) return;
    this.conflicts = [];
    this.status = 'Not saved: the folder keeps its copy.';
    this.publish();
  }

  async setAuto(on: boolean): Promise<void> {
    if (!this.current) return;
    this.current = { ...this.current, auto: on };
    await this.links.put(this.current);
    this.publish();
  }

  /** Remember a folder the document was opened from. */
  async link(
    documentId: string,
    handle: DirectoryHandle,
    from: { texPath: string; saved: SavedHashes }
  ): Promise<void> {
    const link: FolderLink = {
      documentId,
      handle,
      folderName: handle.name,
      parentName: null,
      texPath: from.texPath,
      saved: from.saved,
      savedAt: this.options.now(),
      auto: false,
    };
    await this.links.put(link);
    if (this.documentId === documentId) {
      this.generation++;
      this.current = link;
      this.state = 'granted';
      this.publish();
    }
  }

  /** Stop saving this document to its folder (the files stay). */
  async unlink(): Promise<void> {
    if (!this.current) return;
    await this.links.delete(this.current.documentId);
    this.current = null;
    this.state = null;
    this.conflicts = [];
    this.status =
      'This document is no longer saved to a folder. The files there are untouched.';
    this.publish();
  }

  /**
   * One write at a time: a save during another (⌘S while an automatic one
   * runs) would take the files just written for someone else's changes.
   */
  private write(
    link: FolderLink,
    project: Project,
    overwrite: boolean
  ): Promise<boolean> {
    const turn = this.writing.then(() => {
      const now = this.current;
      const same = now?.documentId === link.documentId;
      return this.writeNow(same ? now : link, project, overwrite);
    });
    this.writing = turn.catch(() => {});
    return turn;
  }

  private async writeNow(
    link: FolderLink,
    project: Project,
    overwrite: boolean
  ): Promise<boolean> {
    let r;
    let versions: VersionsSaveResult = { written: [], kept: [] };
    try {
      r = await saveProject(
        directoryOf(link.handle),
        projectFiles(project, link.texPath),
        link.saved,
        { overwrite }
      );
      if (r.ok) versions = await this.writeVersions(link);
    } catch (e) {
      this.fail(e);
      return false;
    }
    if (!r.ok) {
      this.conflicts = r.conflicts;
      this.paused = true;
      const one = r.conflicts.length === 1;
      this.status = `${list(r.conflicts)} changed in the folder since the last save. Overwrite ${one ? 'it' : 'them'}, or cancel and keep the folder’s ${one ? 'copy' : 'copies'}.`;
      this.publish();
      return false;
    }
    const saved: FolderLink = {
      ...link,
      saved: r.saved,
      savedAt: this.options.now(),
    };
    await this.links.put(saved);
    if (this.current?.documentId === link.documentId) this.current = saved;
    this.conflicts = [];
    const where = `${link.folderName}/${link.parentName ? ` in “${link.parentName}”` : ''}`;
    const n = r.written.length;
    const files = n
      ? `${n} ${n === 1 ? 'file' : 'files'} written`
      : 'nothing had changed';
    const inVersions = versions.written.length
      ? `, and ${versionsWritten(versions.written)} in versions/`
      : '';
    this.status = `Saved to ${where}: ${files}${inVersions}.${versions.kept.length ? ` ${versionsKept(versions.kept)}` : ''}`;
    this.publish();
    return true;
  }

  private async writeVersions(link: FolderLink): Promise<VersionsSaveResult> {
    if (!this.options.versions) return { written: [], kept: [] };
    return saveVersions(
      directoryOf(link.handle),
      link.texPath,
      await this.options.versions(link.documentId)
    );
  }

  private fail(e: unknown): void {
    this.status = `Saving to the folder failed: ${e instanceof Error ? e.message : String(e)}`;
    this.publish();
  }

  private publish(): void {
    const l = this.current;
    this.options.publish({
      supported: this.options.supported,
      documentId: this.documentId,
      link: l
        ? {
            folderName: l.folderName,
            parentName: l.parentName,
            savedAt: l.savedAt,
            auto: l.auto,
          }
        : null,
      permission: this.state,
      conflicts: [...this.conflicts],
      status: this.status,
    });
  }
}
