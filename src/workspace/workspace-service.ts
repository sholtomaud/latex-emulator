import { changeRecords, changes } from '../changes/changes-service.ts';
import { aiUse, aiUseRecords } from '../ai-use/ai-use-service.ts';
import { report } from '../ai-use/report.ts';
import { kits, papers, profileRecord } from '../career/career-service.ts';
import {
  provenanceRecords,
  timestampSaved,
} from '../provenance/provenance-service.ts';
import { comments, commentRecords } from '../comments/comments-service.ts';
import { Workspace } from './workspace.ts';
import type { SavedVersion, VersionMeta } from './workspace.ts';
import { fileNameFor } from './names.ts';
import { saveMessage } from './save-message.ts';
import type { FolderResult, SaveMessage } from './save-message.ts';
import { IndexedDbRepository } from '../storage/indexeddb-repository.ts';
import { MemoryRepository } from '../storage/memory-repository.ts';
import type { DocumentRepository } from '../storage/types.ts';
import { documentStore } from '../store/document-store.ts';
import type { DocumentState } from '../store/document-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { uiStore } from '../store/ui-store.ts';
import { SAMPLE_DOCUMENT } from '../store/sample-document.ts';
import { debounce } from '../util/debounce.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { parsePaneState } from '../assistant/pane.ts';
import { parseReviewDock } from '../comments/review-place.ts';
import { parsePreviewPane, parseSideBar } from '../util/pane-layout.ts';
import type { PaneView } from '../util/pane-layout.ts';
import { activateView, parseSideView } from '../util/side-views.ts';
import type { SideView } from '../util/side-views.ts';
import { downloadText } from '../util/download.ts';
import { requestPrint } from '../store/print-requests.ts';
import type { Bump } from './versions.ts';
import {
  compareVersions,
  labelMessage,
  versionSavedMessage,
} from './versions.ts';
import { BibLibrary } from './bib-library.ts';
import type { AddedEntry } from './bib-library.ts';
import { currentKeyEdits, planMerge } from '../references/duplicates.ts';
import type { MergedReferences } from '../references/duplicates.ts';
import { entryWork, findInput } from '../references/same-work.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { bibStore } from '../store/bib-store.ts';
import { SAMPLE_REFERENCES } from '../store/sample-references.ts';
import { entryFromCsl, lookupReference } from '../references/lookup.ts';
import { searchZotero } from '../references/zotero.ts';
import type {
  ZoteroHit,
  ZoteroSearch,
  ZoteroSource,
} from '../references/zotero.ts';
import { inLibrary } from '../references/library-match.ts';
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { zoteroPluginStore } from '../store/zotero-plugin-store.ts';
import { indexLibrary } from '../references/cite-index.ts';
import { citeLookup } from '../references/cite-lookup.ts';
import { languageClient } from '../workers/language-service.ts';
import type { CiteEntry } from '../references/cite-index.ts';
import { createZoteroTypeahead } from '../references/zotero-typeahead.ts';
import { bibliographyFiles } from '../render/bibliography.ts';
import type { CitationServices } from '../language/cite-services.ts';
import { CiteChecker } from '../references/cite-check.ts';
import { ImageLibrary } from './image-library.ts';
import { withHostFiles } from '../store/host-figures.ts';
import { hostedStore } from '../store/hosted-store.ts';
import { imageStore } from '../store/image-store.ts';
import { downloadBlob } from '../util/download.ts';
import { buildProject } from './project.ts';
import { zip, unzip } from '../util/zip.ts';
import { storageHealth } from '../storage/storage-health.ts';
import { isSealed, seal, unseal } from '../storage/sealed-file.ts';
import { hosted, keepsNothing, ramOnly } from '../policy/policy-service.ts';
import { storageStore } from '../store/storage-store.ts';
import {
  backupFileName,
  backupFiles,
  planRestore,
  readBackup,
  restoreSummary,
} from './backup.ts';
import type { WorkspaceSnapshot } from './backup.ts';
import { FolderSync, MemoryFolderLinks } from './folder-sync.ts';
import type { FolderLinkStore } from './folder-sync.ts';
import { IndexedDbFolderLinks } from '../storage/folder-links.ts';
import { folderStore } from '../store/folder-store.ts';
import { directoryOf } from './fs-access.ts';
import type { DirectoryHandle } from './fs-access.ts';
import { readProject } from './folder-save.ts';
import { importReport, readProjectZip } from './project-import.ts';
import { readVersions } from './folder-versions.ts';
import { mergeBib } from '../references/bib-subset.ts';
import type { Project } from './project.ts';
import { bibDoc, noteDeletion } from '../sync/deletions.ts';

/**
 * Browser wiring for the Workspace: IndexedDB, autosave, file import/export.
 * Components call these actions; they never touch storage directly.
 */

const AUTOSAVE_MS = 400;
let workspace: Workspace | null = null;
let library: BibLibrary | null = null;
let images: ImageLibrary | null = null;
let repository: DocumentRepository | null = null;
let folders: FolderSync | null = null;
let folderLinks: FolderLinkStore | null = null;
/** Persistent storage is asked for once a session, after the first save. */
let persistAsked = false;
/** The Zotero web API key: this session only, never stored (like budget-app's ADR 0020). */
let zoteroKey = '';

const BLOCKED_NOTICE =
  'Close other LaTeX Emulator tabs or windows so the app can finish updating.';

async function openRepository(): Promise<DocumentRepository> {
  if (keepsNothing) return new MemoryRepository();
  try {
    const repo = await IndexedDbRepository.open({
      blocked: () => uiStore.setState({ notice: BLOCKED_NOTICE }),
      versionChange: () => {
        // Starts the save transaction before the connection closes.
        void flush();
        // This connection closes now, so later edits could not be saved:
        // stop taking them rather than lose them (ADR 0019).
        uiStore.setState({
          readOnly: true,
          notice:
            'A newer version of LaTeX Emulator was opened in another tab. This tab is now read-only: reload it to keep working.',
        });
      },
    });
    if (uiStore.getState().notice === BLOCKED_NOTICE)
      uiStore.setState({ notice: '' });
    return repo;
  } catch (error) {
    console.warn('IndexedDB unavailable; documents will not persist.', error);
    return new MemoryRepository();
  }
}

/** `fill`: what the app around this one has to open (ADR 0101). */
export async function startWorkspace(
  fill?: (repo: DocumentRepository) => Promise<void>
): Promise<void> {
  uiStore.setState({
    explorerOpen: readPref('explorer-open') === 'true',
    sideView: parseSideView(readPref('side-view')),
    sideBarWidth: parseSideBar(readPref('side-bar-width')),
    assistantOpen: readPref('assistant-open') === 'true',
    reviewMargin: readPref('review-margin') !== 'false',
    reviewDock: parseReviewDock(readPref('review-dock')),
    ...(({ pinned, width }) => ({
      assistantPinned: pinned,
      assistantWidth: width,
    }))(parsePaneState(readPref('assistant-pane'))),
    ...parsePreviewPane(readPref('preview-pane')),
  });
  uiStore.addEventListener('change', ((e: CustomEvent) => {
    writePref('explorer-open', String(e.detail.explorerOpen));
    writePref('side-view', e.detail.sideView);
    writePref('side-bar-width', String(e.detail.sideBarWidth));
    writePref('review-margin', String(e.detail.reviewMargin));
    writePref('review-dock', e.detail.reviewDock);
    writePref('assistant-open', String(e.detail.assistantOpen));
    writePref(
      'assistant-pane',
      JSON.stringify({
        pinned: e.detail.assistantPinned,
        width: e.detail.assistantWidth,
      })
    );
    writePref(
      'preview-pane',
      JSON.stringify({
        view: e.detail.view,
        pinned: e.detail.previewPinned,
        share: e.detail.previewShare,
      })
    );
  }) as EventListener);

  const repo = await openRepository();
  await fill?.(repo);
  repository = repo;
  workspace = new Workspace(repo, {
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    prefs: {
      getActiveId: () => readPref('active-document'),
      setActiveId: (id) => writePref('active-document', id),
    },
    publish: (state) => {
      const switched = state.activeId !== workspaceStore.getState().activeId;
      workspaceStore.setState({
        ...state,
        ready: true,
        // A message about another document's versions would mislead.
        ...(switched ? { versionStatus: '' } : {}),
      });
      if (switched) documentStore.setState({ source: state.activeSource });
    },
  });
  await workspace.init({ name: 'A Short Example', source: SAMPLE_DOCUMENT });

  library = new BibLibrary(repo, {
    now: () => Date.now(),
    publish: (state) => bibStore.setState({ ...state }),
  });
  // The starter references.bib is added once; deleting it is respected.
  const seeded = readPref('bib-seeded') === 'true';
  await library.init(
    seeded || fill
      ? undefined
      : { name: 'references', source: SAMPLE_REFERENCES }
  );
  if (!fill) writePref('bib-seeded', 'true');
  bibStore.setState({
    zotero: {
      source: readPref('zotero-source') === 'web' ? 'web' : 'local',
      userId: readPref('zotero-user') ?? '',
      typeahead: readPref('zotero-typeahead') === 'true',
    },
  });

  images = new ImageLibrary(repo, {
    now: () => Date.now(),
    publish: (state) => imageStore.setState({ ...state }),
  });
  await images.init();
  const openImages = () => {
    const id = workspaceStore.getState().activeId;
    if (id && id !== imageStore.getState().documentId) void images?.open(id);
  };
  openImages();
  workspaceStore.addEventListener('change', openImages);

  await startFolders();

  const saveLater = debounce(() => void flush(), AUTOSAVE_MS);
  documentStore.addEventListener('change', ((_e: CustomEvent<DocumentState>) =>
    saveLater()) as EventListener);
  // Don't lose the last keystrokes when the tab is closed or hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
  window.addEventListener('pagehide', () => void flush());

  void refreshStorage();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshStorage();
  });
  if (ramOnly) warnBeforeClosing();
}

/** RAM-only (ADR 0065): work newer than the last backup ends with the tab. */
let atRisk = false;
function warnBeforeClosing() {
  const changed = () => (atRisk = true);
  for (const store of [documentStore, bibStore, imageStore, comments.store])
    store.addEventListener('change', changed);
  window.addEventListener('beforeunload', (e) => {
    if (atRisk) e.preventDefault();
  });
}

const SAVE_FAILED =
  'Your latest changes could not be saved in this browser. Copy your text somewhere safe, then reload the page.';

/** Save the editor's text to the open document now. False when it can't. */
async function flush(): Promise<boolean> {
  if (!workspace || refilling) return false;
  try {
    await workspace.save(documentStore.getState().source);
  } catch (error) {
    console.error('Saving failed.', error);
    if (!uiStore.getState().readOnly) uiStore.setState({ notice: SAVE_FAILED });
    return false;
  }
  if (uiStore.getState().notice === SAVE_FAILED)
    uiStore.setState({ notice: '' });
  refreshStorageLater();
  if (folders?.wantsAutoSave()) saveToFolderLater();
  if (!persistAsked && hosted === null) {
    persistAsked = true;
    void requestPersistence();
  }
  return true;
}

/**
 * Ask the browser not to clear our storage under pressure. Chrome decides
 * by itself (installed or often-used sites); Firefox asks the user, which
 * is why this waits for the first save rather than the first visit.
 */
async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted()))
      await navigator.storage.persist();
  } catch {
    // Not available here: the status line says so.
  }
  await refreshStorage();
}

async function persisted(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted
      ? await navigator.storage.persisted()
      : null;
  } catch {
    return null;
  }
}

/** Gather the browser's storage facts and publish the status line. */
async function refreshStorage(): Promise<void> {
  let docs: { updatedAt: number; createdAt: number }[] = [];
  try {
    docs = (await repository?.list()) ?? [];
  } catch {
    // The connection closed (a newer version took over): no dates.
  }
  let estimate: StorageEstimate = {};
  try {
    estimate = (await navigator.storage?.estimate?.()) ?? {};
  } catch {
    // No estimate: the usage line is left out.
  }
  const lastBackup = Number(readPref('last-backup'));
  storageStore.setState({
    health: storageHealth({
      persisted: await persisted(),
      usage: estimate.usage ?? null,
      quota: estimate.quota ?? null,
      lastBackupAt: lastBackup > 0 ? lastBackup : null,
      memoryOnly: ramOnly,
      lastEditAt: docs.length
        ? Math.max(...docs.map((d) => d.updatedAt))
        : null,
      firstCreatedAt: docs.length
        ? Math.min(...docs.map((d) => d.createdAt))
        : null,
      now: Date.now(),
    }),
  });
}
const refreshStorageLater = debounce(() => void refreshStorage(), 1500);

/** Everything in the repository, for a backup. */
async function snapshot(repo: DocumentRepository): Promise<WorkspaceSnapshot> {
  const documents = await repo.list();
  const versions = (
    await Promise.all(documents.map((d) => repo.listVersions(d.id)))
  ).flat();
  const entries = await repo.listImages();
  const blobs: WorkspaceSnapshot['blobs'] = [];
  for (const sha256 of new Set(entries.map((e) => e.sha256))) {
    const blob = await repo.getImageBlob(sha256);
    if (blob)
      blobs.push({
        sha256,
        bytes: new Uint8Array(await blob.blob.arrayBuffer()),
      });
  }
  // Pending typing is saved first, so the backup has the latest anchors.
  await comments.flush();
  await changes.flush();
  await aiUse.flush();
  return {
    documents,
    versions,
    bibFiles: await repo.listBibFiles(),
    images: entries.filter((e) => blobs.some((b) => b.sha256 === e.sha256)),
    blobs,
    comments: await commentRecords.all(),
    changes: await changeRecords.all(),
    aiUse: await aiUseRecords.all(),
    provenance: await provenanceRecords.all(),
    papers: await papers.all(),
    profile: await profileRecord.saved(),
    outreach: await kits.all(),
  };
}

/** Run a backup or restore with the buttons disabled and errors reported. */
async function storageTask(fn: (repo: DocumentRepository) => Promise<string>) {
  const repo = repository;
  if (!repo || storageStore.getState().busy) return;
  if (uiStore.getState().readOnly) {
    storageStore.setState({ status: 'Reload this tab first.' });
    return;
  }
  storageStore.setState({ busy: true, status: '' });
  let status: string;
  try {
    await flush();
    status = await fn(repo);
  } catch (error) {
    console.error(error);
    status = error instanceof Error ? error.message : String(error);
  }
  storageStore.setState({ busy: false, status });
  await refreshStorage();
}

/**
 * The open document as a pdflatex project folder (ADR 0015). A
 * \bibliography file missing from the library is left out; the editor
 * already flags it (ref/missing-bib-file).
 */
async function openProject(): Promise<Project | null> {
  const { activeId: id, documents } = workspaceStore.getState();
  const doc = documents.find((d) => d.id === id);
  if (!id || !doc || !images) return null;
  const { source } = documentStore.getState();
  return buildProject({
    name: doc.name,
    source,
    bibFiles: bibStore.getState().sources,
    images: await withHostFiles(source, await images.filesOf(id)),
  });
}

type PickerWindow = {
  showDirectoryPicker?: (options: {
    id?: string;
    mode: 'readwrite';
  }) => Promise<DirectoryHandle>;
};

/** The browser's folder picker; null when cancelled. */
async function pickFolder(): Promise<DirectoryHandle | null> {
  const picker = (window as unknown as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    return await picker({ id: 'latex-projects', mode: 'readwrite' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}

/** Folders on this computer (ADR 0015 phase B), where the browser has the API. */
async function startFolders(): Promise<void> {
  try {
    folderLinks = await IndexedDbFolderLinks.open();
  } catch {
    folderLinks = new MemoryFolderLinks();
  }
  folders = new FolderSync(folderLinks, {
    supported:
      typeof (window as unknown as PickerWindow).showDirectoryPicker ===
      'function',
    pick: pickFolder,
    now: () => Date.now(),
    publish: (state) => folderStore.setState({ ...state }),
    versions: async (id) => (repository ? repository.listVersions(id) : []),
  });
  const follow = () => {
    const id = workspaceStore.getState().activeId;
    if (id && id !== folderStore.getState().documentId) void folders?.open(id);
  };
  follow();
  workspaceStore.addEventListener('change', follow);
}

const saveToFolderLater = debounce(async () => {
  if (!folders?.wantsAutoSave()) return;
  const project = await openProject();
  if (project) await folders.autoSave(project);
}, 1500);

/** Save to the open document's folder; null when it has none. */
async function saveToLinkedFolder(): Promise<FolderResult | null> {
  const { link, documentId } = folderStore.getState();
  if (!folders || !link || documentId !== workspaceStore.getState().activeId)
    return null;
  let saved = false;
  try {
    const project = await openProject();
    saved = !!project && (await folders.save(project));
  } catch (error) {
    folders.say(error instanceof Error ? error.message : String(error));
  }
  const { status } = folderStore.getState();
  return { name: link.folderName, saved, status };
}

export const folderActions = {
  /** Save the open document's project to its folder (picking one the first time). */
  save: (overwrite = false) =>
    act(async () => {
      const project = await openProject();
      if (project) await folders?.save(project, { overwrite });
    }),
  cancel: () => folders?.cancel(),
  setAuto: (on: boolean) => folders?.setAuto(on),
  unlink: () => folders?.unlink(),
  /** Open a project folder as a new document, and save back into it. */
  open: () =>
    act(async (w) => {
      if (!folders || !images || !library) return;
      const handle = await pickFolder().catch(() => null);
      if (!handle) return;
      const read = await readProject(directoryOf(handle));
      if (!read.ok) return folders.say(read.message);
      const p = read.project;
      await w.importFile(p.texPath, p.source);
      const id = workspaceStore.getState().activeId!;
      // Versions saved there (ADR 0015 B2), each checked against its SHA-256.
      const onDisk = await readVersions(directoryOf(handle));
      const restored = await w.importVersions(onDisk.versions);
      await images.open(id);
      for (const image of p.images)
        await images.add(image.name, image.bytes as Uint8Array<ArrayBuffer>, {
          keepPath: true,
        });
      // The library is the one store of entries (ADR 0020): the folder's
      // .bib (a subset written for this document) adds what the library
      // lacks; a key in both keeps the library's copy, and is reported.
      const notes = [`Opened ${p.texPath} from ${handle.name}/.`];
      if (restored)
        notes.push(
          `Brought back ${restored} ${restored === 1 ? 'version' : 'versions'} from versions/.`
        );
      if (onDisk.rejected.length)
        notes.push(`Not brought back: ${onDisk.rejected.join('; ')}.`);
      const saved = { ...p.saved };
      for (const file of await addBibFiles(p.bibFiles, notes, 'folder'))
        // Not a baseline: saving asks before replacing the folder's copy.
        delete saved[file];
      await folders.link(id, handle, { texPath: p.texPath, saved });
      if (p.missing.length)
        notes.push(`Not in the folder: ${p.missing.join(', ')}.`);
      folders.say(notes.join(' '));
    }),
};

/**
 * Add a project's .bib files to the library, which is the one store of
 * entries (ADR 0020): a file the library lacks is added whole; otherwise
 * only the entries it lacks are, and a key in both keeps the library's
 * copy and is reported. Returns the files that differ.
 */
async function addBibFiles(
  bibFiles: { name: string; source: string }[],
  notes: string[],
  from: 'folder' | 'zip'
): Promise<string[]> {
  const differ: string[] = [];
  if (!library) return differ;
  for (const bib of bibFiles) {
    const file = `${bib.name}.bib`;
    const mine = bibStore.getState().sources[bib.name];
    if (mine === undefined) {
      await library.importFile(file, bib.source);
      continue;
    }
    const merge = mergeBib(mine, bib.source);
    if (merge.added.length) {
      await library.importFile(file, merge.text);
      const n = merge.added.length;
      notes.push(
        `Added ${n} ${n === 1 ? 'entry' : 'entries'} to ${file} from the ${from}.`
      );
    }
    if (merge.differing.length) {
      const one = merge.differing.length === 1;
      notes.push(
        `${merge.differing.join(', ')} ${one ? 'differs' : 'differ'} in the ${from}’s ${file}; your library’s copy was kept.`
      );
      differ.push(file);
    }
  }
  return differ;
}

/**
 * An Overleaf or Prism export (ADR 0028): each project in the zip becomes a
 * document with its images and .bib entries, and a report of what didn't
 * come along.
 */
async function importProjectZip(w: Workspace, file: File): Promise<void> {
  let status: string;
  try {
    const read = await readProjectZip(
      await unzip(new Uint8Array(await file.arrayBuffer())),
      file.name
    );
    if (!read.ok) status = read.message;
    else {
      const reports: string[] = [];
      for (const p of read.projects) {
        await w.importFile(`${p.name}.tex`, p.source);
        const id = workspaceStore.getState().activeId!;
        if (images) {
          await images.open(id);
          for (const image of p.images)
            await images.add(
              image.name,
              image.bytes as Uint8Array<ArrayBuffer>,
              { keepPath: true }
            );
        }
        const notes = [importReport(p)];
        await addBibFiles(p.bibFiles, notes, 'zip');
        reports.push(notes.join(' '));
      }
      status = reports.join(' ');
    }
  } catch (e) {
    status = e instanceof Error ? e.message : String(e);
  }
  workspaceStore.setState({ importStatus: status });
}

/** After .zip in an encrypted backup's name (sealed-file.ts). */
const SEALED = '.encrypted';

export const storageActions = {
  /** The whole workspace as one zip (ADR 0019). */
  backup: (passphrase?: string) =>
    storageTask(async (repo) => {
      const now = new Date();
      const files = backupFiles(await snapshot(repo), now.getTime());
      const archive = await zip(files, now);
      const name =
        backupFileName(now) + (passphrase === undefined ? '' : SEALED);
      downloadBlob(
        name,
        passphrase === undefined
          ? new Blob([archive], { type: 'application/zip' })
          : new Blob([await seal(archive, passphrase)])
      );
      atRisk = false;
      writePref('last-backup', String(now.getTime()));
      void requestPersistence();
      return `Backed up to ${name}. Keep it somewhere other than this browser.`;
    }),
  /** Merge a backup into this browser: the newer copy of each item wins. */
  restore: (file: File, passphrase = '') =>
    storageTask(async (repo) => {
      let archive = new Uint8Array(await file.arrayBuffer());
      if (isSealed(archive)) {
        if (!passphrase)
          return 'That backup is encrypted. Type its passphrase under Encrypted backup, then restore it again.';
        archive = await unseal(archive, passphrase);
      }
      const read = await readBackup(await unzip(archive));
      if (!read.ok) return read.message;
      const now = await snapshot(repo);
      const plan = planRestore(
        {
          documents: now.documents,
          versionIds: new Set(now.versions.map((v) => v.id)),
          bibFiles: now.bibFiles,
          images: now.images,
          blobShas: new Set(now.blobs.map((b) => b.sha256)),
          comments: now.comments,
          changes: now.changes,
          aiUse: now.aiUse,
          provenance: now.provenance,
          papers: now.papers,
          profile: now.profile,
          outreach: now.outreach,
          untouched: {
            documents: new Set(
              now.documents
                .filter((d) => d.source === SAMPLE_DOCUMENT)
                .map((d) => d.id)
            ),
            bibFiles: new Set(
              now.bibFiles
                .filter((b) => b.source === SAMPLE_REFERENCES)
                .map((b) => b.name)
            ),
          },
        },
        read.backup
      );
      for (const id of plan.remove) {
        await repo.delete(id);
        await repo.deleteVersions(id);
        await repo.deleteImages(id);
      }
      for (const d of plan.documents) await repo.put(d);
      for (const v of plan.versions) await repo.addVersion(v);
      for (const b of plan.bibFiles) await repo.putBibFile(b);
      for (const i of plan.images) await repo.putImage(i.entry, i.blob);
      for (const c of plan.comments) await commentRecords.put(c);
      for (const c of plan.changes) await changeRecords.put(c);
      for (const r of plan.aiUse) await aiUseRecords.put(r);
      for (const r of plan.provenance) await provenanceRecords.restore(r);
      for (const p of plan.papers) await papers.restore(p);
      if (plan.profile) await profileRecord.restore(plan.profile);
      for (const k of plan.outreach) await kits.restore(k);
      await reload();
      await commentRecords.reload();
      await changeRecords.reload();
      await aiUseRecords.reload();
      return restoreSummary(plan);
    }),
};

/** Re-read everything from storage (after a restore). */
async function reload(): Promise<void> {
  if (!workspace) return;
  await workspace.init({ name: 'A Short Example', source: SAMPLE_DOCUMENT });
  documentStore.setState({ source: workspaceStore.getState().activeSource });
  await library?.init();
  await images?.init();
  const id = workspaceStore.getState().activeId;
  if (id) await images?.open(id);
}

/** What syncing with another device needs of all this (ADR 0103). */
export const syncParts = () =>
  workspace && library && images && repository
    ? { workspace, library, images, repo: repository, save: flush }
    : null;

/** What is on the screen isn't what is being read in: don't save it. */
let refilling = false;

/** Everything here, with what was just typed: for the host to keep (ADR 0101). */
export async function currentSnapshot(): Promise<WorkspaceSnapshot | null> {
  if (!repository || !(await flush())) return null;
  return snapshot(repository);
}

/** Put a host's documents in place of those here. */
export async function refill(
  fill: (repo: DocumentRepository) => Promise<void>
): Promise<void> {
  const repo = repository;
  if (!repo) return;
  refilling = true;
  try {
    for (const { id } of await repo.list()) {
      await repo.delete(id);
      await repo.deleteVersions(id);
      await repo.deleteImages(id);
    }
    for (const { name } of await repo.listBibFiles())
      await repo.deleteBibFile(name);
    await fill(repo);
    await reload();
  } finally {
    refilling = false;
  }
}

/** Every action saves pending edits first, so switching never loses text. */
async function act(fn: (w: Workspace) => Promise<void> | void): Promise<void> {
  if (!workspace) return;
  await flush();
  await fn(workspace);
}

/** Keep which text of a new version the assistant wrote (ADR 0040). */
async function noteAiUse(w: Workspace, saved: SavedVersion): Promise<void> {
  const text = saved.created && w.exportVersion(saved.id)?.text;
  if (typeof text === 'string') await aiUse.versionSaved(saved.id, text);
}

export const workspaceActions = {
  /**
   * Save by hand (#226), without the autosave's wait, and to the document's
   * folder when it has one. Says how it went.
   */
  save: async (): Promise<SaveMessage> => {
    // Together: the browser may ask to allow the folder, which it only does
    // soon after a key or a click.
    const [saved, folder] = await Promise.all([flush(), saveToLinkedFolder()]);
    return saveMessage({
      saved,
      // The app around this one has it (ADR 0101).
      memoryOnly: hosted === null && repository instanceof MemoryRepository,
      folder,
    });
  },
  open: (id: string) => act((w) => w.open(id)),
  create: () => act((w) => w.create()),
  /** Open a new document that starts with this text (a cover letter). */
  createFrom: (name: string, source: string, { withImages = false } = {}) =>
    act(async (w) => {
      const from = workspaceStore.getState().activeId;
      const files = withImages && from ? await images?.filesOf(from) : [];
      await w.create(name, source);
      const id = workspaceStore.getState().activeId;
      if (!images || !id || !files?.length) return;
      await images.open(id);
      for (const file of files)
        await images.add(file.name, file.bytes as Uint8Array<ArrayBuffer>, {
          keepPath: true,
        });
    }),
  rename: (id: string, name: string) => act((w) => w.rename(id, name)),
  delete: (id: string) =>
    act(async (w) => {
      // The app around this one has it (ADR 0101).
      if (id === hostedStore.getState().paperId) return;
      noteDeletion(id);
      await w.delete(id);
      await images?.deleteDocument(id);
      await folderLinks?.delete(id).catch(() => {});
    }),
  /**
   * A .tex file, an Overleaf or Prism project zip (ADR 0028), or a
   * co-author's Word file (ADR 0045).
   */
  importFile: (file: File) =>
    act(async (w) =>
      /\.docx$/i.test(file.name)
        ? (await import('../docx/word-import-service.ts')).importWordFile(
            w,
            file
          )
        : /\.zip$/i.test(file.name) || file.type === 'application/zip'
          ? importProjectZip(w, file)
          : w.importFile(file.name, await file.text())
    ),
  download: (id?: string) =>
    act((w) => {
      const file = id ? w.exportDocument(id) : w.exportActive();
      if (file) downloadText(file.fileName, file.text, 'application/x-tex');
    }),
  /**
   * The open document as a pdflatex project folder in a .zip (ADR 0015).
   * A \bibliography file missing from the library is left out; the editor
   * already flags it (ref/missing-bib-file).
   */
  downloadProject: () =>
    act(async () => {
      const project = await openProject();
      if (!project) return;
      const bytes = await zip(project.files, new Date());
      downloadBlob(
        project.fileName,
        new Blob([bytes], { type: 'application/zip' })
      );
    }),
  saveVersion: (bump: Bump = 'patch') =>
    act(async (w) => {
      const saved = await w.saveVersion(bump);
      workspaceStore.setState({
        versionStatus: versionSavedMessage(saved, bump),
      });
      await noteAiUse(w, saved);
      if (saved.created) void folders?.saveVersions();
      timestampSaved(saved);
    }),
  /** The versions of any document, newest first. */
  versionsOf: async (id: string): Promise<VersionMeta[]> =>
    repository
      ? (await repository.listVersions(id)).sort((a, b) =>
          compareVersions(b.version, a.version)
        )
      : [],
  /** Label a version ("submitted"…); an empty label removes it. */
  setVersionLabel: (versionId: string, label: string) =>
    act(async (w) => {
      await w.setVersionLabel(versionId, label);
      void folders?.saveVersions();
      const v = workspaceStore
        .getState()
        .versions.find((x) => x.id === versionId);
      if (v)
        workspaceStore.setState({
          versionStatus: labelMessage(v.version, v.label ?? null),
        });
    }),
  downloadVersion: (versionId: string) =>
    act((w) => {
      const file = w.exportVersion(versionId);
      if (file) downloadText(file.fileName, file.text, 'application/x-tex');
    }),
  /** A version as its .tex file, for a repository (ADR 0060). */
  versionFile: (versionId: string) =>
    workspace?.exportVersion(versionId) ?? null,
  /** A version's text, for comparing versions (ADR 0044). */
  versionSource: (versionId: string): string | null =>
    workspace?.exportVersion(versionId)?.text ?? null,
  /**
   * Print a preprint of a version; without one, of the current text (saved
   * as a new patch version first if it changed since the last version).
   */
  preprint: (versionId?: string) =>
    act(async (w) => {
      // The first version of a document a preprint is made from is a minor
      // release (0.1.0), not a patch; later ones are patches.
      const bump = workspaceStore.getState().versions.length
        ? 'patch'
        : 'minor';
      const saved = versionId ? null : await w.saveVersion(bump);
      if (saved) await noteAiUse(w, saved);
      if (saved?.created) void folders?.saveVersions();
      if (saved) timestampSaved(saved);
      const id = versionId ?? saved!.id;
      const p = w.preprintOf(id);
      const { activeId } = workspaceStore.getState();
      if (!p || !activeId) return;
      // The DOI and timestamp it has by now (ADR 0060).
      const proof = await provenanceRecords.stamp(activeId, id);
      requestPrint({
        source: p.source,
        title: p.title,
        stamp: { ...p.stamp, ...proof },
      });
    }),
  /**
   * Print the AI-use report (ADR 0040) of a version, or of the current text
   * without one.
   */
  aiUseReport: (versionId?: string) =>
    act((w) => {
      const { activeId, documents, versions } = workspaceStore.getState();
      const name = documents.find((d) => d.id === activeId)?.name ?? '';
      const version = versions.find((v) => v.id === versionId);
      const state = aiUse.store.getState();
      const blocks = versionId ? aiUse.versionUse(versionId) : state.blocks;
      if (!blocks) {
        workspaceStore.setState({
          versionStatus: `v${version?.version} has no AI-use record: it was saved before recording began, or in another browser.`,
        });
        return;
      }
      requestPrint({
        source: report({
          name,
          source: versionId
            ? (w.exportVersion(versionId)?.text ?? '')
            : state.source,
          blocks,
          version,
          since: state.since,
          now: Date.now(),
        }),
        title: fileNameFor(
          `${name}${version ? ` v${version.version}` : ''} AI use`,
          ''
        ),
      });
    }),
  importBib: async (file: File) => {
    if (!library) return;
    const r = await library.importFile(file.name, await file.text());
    const entries = `${r.entries} ${r.entries === 1 ? 'entry' : 'entries'}`;
    const problems = r.warnings.length
      ? `; ${r.warnings.length} problem${r.warnings.length === 1 ? '' : 's'}: ${r.warnings.join(' ')}`
      : '';
    bibStore.setState({
      status: `Imported ${r.name}.bib: ${entries}${problems}. Use \\bibliography{${r.name}}.`,
    });
  },
  /** Look up a DOI/arXiv ID/URL and append the entry to `fileName`.bib. */
  addReference: async (input: string, fileName: string): Promise<boolean> => {
    if (!library) return false;
    // Already there: nothing to look up (ADR 0100).
    const have = findInput(bibStore.getState().sources, input, fileName);
    if (have) {
      bibStore.setState({ status: alreadyThere(have) });
      return true;
    }
    bibStore.setState({ status: `Looking up ${input.trim()}…` });
    const r = await lookupReference(input, {
      fetch: (...args) => fetch(...args),
      today: new Date(),
      taken: library.keys(),
    });
    if (!r.ok) {
      bibStore.setState({ status: r.message });
      return false;
    }
    const put = await library.addEntry(fileName, r.text);
    bibStore.setState({
      status:
        r.from === 'doi' || !put.added
          ? addedMessage(put)
          : `Added ${put.key} to ${fileName}.bib. Add its author and title: a web address alone has no citation record.`,
    });
    return true;
  },
  /** Add a work described as CSL-JSON (the author's own deposit). */
  addCsl: async (csl: unknown): Promise<string | null> => {
    if (!library) return null;
    const { text } = entryFromCsl(csl, library.keys());
    return (await library.addEntry(citedFile(), text)).key;
  },
  /** Set fields of an entry in the references library. */
  setBibFields: async (
    file: string,
    key: string,
    fields: Record<string, string>
  ) => library?.setFields(file, key, fields),
  cleanBib: async (name: string) => {
    if (!library) return;
    const changes = await library.cleanFile(name);
    bibStore.setState({
      status: changes.length
        ? `Cleaned ${name}.bib (${changes.length} ${changes.length === 1 ? 'fix' : 'fixes'}): ${changes.join('; ')}.`
        : `${name}.bib is tidy: layout only, no fixes needed.`,
    });
  },
  setZotero: (source: 'local' | 'web', userId: string, apiKey?: string) => {
    if (apiKey !== undefined) zoteroKey = apiKey;
    zoteroTypeahead.reset();
    citeChecker.reset();
    writePref('zotero-source', source);
    writePref('zotero-user', userId.trim());
    bibStore.setState({
      zotero: { ...bibStore.getState().zotero, source, userId: userId.trim() },
    });
  },
  setZoteroTypeahead: (on: boolean) => {
    writePref('zotero-typeahead', String(on));
    zoteroTypeahead.reset();
    bibStore.setState({
      zotero: { ...bibStore.getState().zotero, typeahead: on },
    });
  },
  searchZotero: async (query: string) => {
    bibStore.setState({ status: 'Searching Zotero…', zoteroHits: [] });
    const r = await searchLibrary(zoteroSource(), query);
    bibStore.setState(
      r.ok
        ? {
            zoteroHits: r.hits,
            status: foundInZotero(r.hits.length),
          }
        : { status: r.message }
    );
  },
  /** Add the Zotero search result at `index` to `fileName`.bib. */
  addZoteroHit: async (index: number, fileName: string) => {
    const hit = bibStore.getState().zoteroHits[index];
    if (hit) await addHit(hit, fileName);
  },
  /** Search Zotero without showing the results in References (#229). */
  findInZotero: (query: string): Promise<ZoteroSearch> =>
    searchLibrary(zoteroSource(), query),
  /** Where addFromZotero puts an entry. */
  citedFile: (): string => citedFile(),
  /** The library's entry for a work found in Zotero, if it has one. */
  entryFor: (hit: ZoteroHit): CiteEntry | undefined => {
    const entries = libraryEntries();
    const has = inLibrary(hit, entries);
    if (has) return has;
    try {
      const { text } = entryFromCsl(hit.csl, new Set());
      const same = entryWork(bibStore.getState().sources, text);
      return entries.find((e) => e.key === same?.key);
    } catch {
      return undefined; // Not a CSL record: adding it says so.
    }
  },
  /** Add it to the document's .bib file, once. Returns what to say. */
  addFromZotero: async (hit: ZoteroHit): Promise<string> => {
    const has = workspaceActions.entryFor(hit);
    return has ? alreadyThere(has) : addHit(hit, citedFile());
  },
  /** Make one entry of each work a file has twice (ADR 0100). */
  mergeDuplicates: async () => {
    const done = await mergeReferences(null);
    if (typeof done === 'string') bibStore.setState({ status: done });
    else updateCitations();
  },
  /** Put back the files the last merge changed, where nothing has since. */
  undoMerge: async () => {
    const undo = lastMerge;
    lastMerge = [];
    if (!library || !undo.length) return;
    let all = true;
    for (const { file, before, after } of undo)
      all = (await library.replaceFile(file, after, before)) && all;
    bibStore.setState({
      canUndoMerge: false,
      status: all
        ? 'The duplicates are back. Citations keep the keys they have now.'
        : 'That .bib file has changed since, so the merge stays.',
    });
  },
  /** Cite merged works by the keys they have now, as one undo step. */
  updateCitations: () => updateCitations(),
  /** Open a .bib file's text, or close it (null). */
  editBib: (name: string | null) => bibStore.setState({ editing: name }),
  /** Save the edited text; why it wasn't, or ''. */
  saveBib: async (
    name: string,
    base: string,
    text: string
  ): Promise<'' | 'changed' | 'failed'> => {
    if (!library || uiStore.getState().readOnly) return 'failed';
    try {
      if (!(await library.replaceFile(name, base, text))) return 'changed';
    } catch (error) {
      console.error(error);
      return 'failed';
    }
    bibStore.setState({ status: `Saved ${name}.bib.` });
    return '';
  },
  deleteBib: async (name: string) => {
    noteDeletion(bibDoc(name));
    await library?.delete(name);
    bibStore.setState({ status: '' });
  },
  downloadBib: (name: string) => {
    const file = library?.exportFile(name);
    if (file) downloadText(file.fileName, file.text, 'application/x-bibtex');
  },
  /** Add image files (or a pasted image, named null) to the open document. */
  addImages: async (files: { name: string | null; blob: Blob }[]) => {
    if (!images) return;
    const added: string[] = [];
    const problems: string[] = [];
    for (const f of files) {
      const r = await images.add(
        f.name,
        new Uint8Array(await f.blob.arrayBuffer())
      );
      if (r.ok) added.push(r.name);
      else problems.push(r.message);
    }
    const use = added.length
      ? `Added ${added.join(', ')}. Use \\includegraphics{${added[0]}}.`
      : '';
    imageStore.setState({
      status: [use, ...problems].filter(Boolean).join(' '),
    });
  },
  reuseImage: async (entryId: string) => {
    const r = await images?.reuse(entryId);
    if (r)
      imageStore.setState({
        status: r.ok
          ? `Added ${r.name}. Use \\includegraphics{${r.name}}.`
          : r.message,
      });
  },
  renameImage: async (name: string, newName: string): Promise<boolean> => {
    const r = await images?.rename(name, newName);
    if (!r) return false;
    imageStore.setState({
      status: r.ok ? `Renamed to ${r.name}.` : r.message,
    });
    return r.ok;
  },
  deleteImage: async (name: string) => {
    await images?.delete(name);
    imageStore.setState({ status: '' });
  },
  downloadImage: (name: string) => {
    const file = images?.file(name);
    if (file) downloadBlob(file.fileName, file.blob);
  },
  toggleExplorer: () =>
    uiStore.setState({ explorerOpen: !uiStore.getState().explorerOpen }),
  /** The secondary side bar (ADR 0022), independent of the primary one. */
  toggleAssistant: () =>
    uiStore.setState({ assistantOpen: !uiStore.getState().assistantOpen }),
  closeAssistant: () => uiStore.setState({ assistantOpen: false }),
  /** Both panes, or only one of them (#217). */
  setPaneView: (view: PaneView) => uiStore.setState({ view }),
  /** Close the preview, or bring it back. */
  togglePreview: () =>
    uiStore.setState({
      view: uiStore.getState().view === 'editor' ? 'both' : 'editor',
    }),
  /** Only the page, or the editor beside it again. */
  togglePageOnly: () =>
    uiStore.setState({
      view: uiStore.getState().view === 'preview' ? 'both' : 'preview',
    }),
  setPreviewPinned: (previewPinned: boolean) =>
    uiStore.setState({ previewPinned }),
  setPreviewShare: (previewShare: number) => uiStore.setState({ previewShare }),
  /** Pinned as a column, or floating (ADR 0023). */
  setAssistantPinned: (pinned: boolean) =>
    uiStore.setState({ assistantPinned: pinned }),
  setAssistantWidth: (width: number) =>
    uiStore.setState({ assistantWidth: width }),
  setSideBarWidth: (width: number) => uiStore.setState({ sideBarWidth: width }),
  /** An activity bar icon: open its view, or close the side bar (ADR 0022). */
  showView: (view: SideView) =>
    uiStore.setState(activateView(uiStore.getState(), view)),
};

/** The count of a Zotero search's results, in words. */
export const foundInZotero = (n: number): string =>
  n
    ? `${n} ${n === 1 ? 'item' : 'items'} in Zotero.`
    : 'Nothing in Zotero matches.';

const alreadyThere = ({ key, file }: { key: string; file: string }) =>
  `${key} is already in ${file}.bib. Cite it with \\citep{${key}}.`;

const addedMessage = (e: AddedEntry) =>
  e.added
    ? `Added ${e.key} to ${e.file}.bib. Cite it with \\citep{${e.key}}.`
    : alreadyThere(e);

/** What the last merge changed, to undo it. */
let lastMerge: { file: string; before: string; after: string }[] = [];

/**
 * Merge duplicates in the library (ADR 0100). The document is left to the
 * caller: until it is changed, the old keys go on working.
 */
export async function mergeReferences(
  pair: { keep: string; drop: string } | null
): Promise<MergedReferences | string> {
  if (!library || uiStore.getState().readOnly)
    return 'The references can’t be changed in this tab: reload it.';
  const { sources } = bibStore.getState();
  const source = documentStore.getState().source;
  const plan = planMerge(sources, source, pair);
  if (typeof plan === 'string') return plan;
  const undo: typeof lastMerge = [];
  for (const [file, after] of Object.entries(plan.files)) {
    const before = sources[file];
    if (await library.replaceFile(file, before, after))
      undo.push({ file, before, after });
  }
  lastMerge = undo;
  const merged = plan.merged.filter((m) => undo.some((u) => u.file === m.file));
  const n = merged.reduce((sum, m) => sum + m.drop.length, 0);
  bibStore.setState({
    canUndoMerge: undo.length > 0,
    status: `Merged ${n} ${n === 1 ? 'duplicate' : 'duplicates'}: ${merged
      .map((m) => `${m.drop.join(', ')} into ${m.keep}`)
      .join('; ')}.`,
  });
  return {
    merged,
    citations: currentKeyEdits(source, bibStore.getState().sources).length,
  };
}

function updateCitations() {
  const edits = currentKeyEdits(
    documentStore.getState().source,
    bibStore.getState().sources
  );
  if (edits.length && !uiStore.getState().readOnly) requestEdits(edits);
}

/** Add a Zotero item to `fileName`.bib, and say how it went. */
async function addHit(hit: ZoteroHit, fileName: string): Promise<string> {
  if (!library) return '';
  let status: string;
  try {
    const { text } = entryFromCsl(hit.csl, library.keys());
    status = addedMessage(await library.addEntry(fileName, text));
  } catch {
    status = 'That Zotero item could not be converted.';
  }
  bibStore.setState({ status });
  return status;
}

/**
 * This computer's Zotero is reached through our plugin once it is
 * connected: Zotero's own local API drops requests from web pages
 * (ADR 0009, ADR 0024). The web library is searched as before.
 */
async function searchLibrary(
  source: ZoteroSource,
  query: string
): Promise<ZoteroSearch> {
  if (source.kind === 'local') {
    const viaPlugin = await zoteroPluginActions.search(query);
    if (viaPlugin) return viaPlugin;
  }
  return searchZotero(source, query, { fetch: (...args) => fetch(...args) });
}
// Connected, disconnected or reconnected: try suggestions again.
zoteroPluginStore.addEventListener('change', () => zoteroTypeahead.reset());

function zoteroSource(): ZoteroSource {
  const { source, userId } = bibStore.getState().zotero;
  return source === 'web'
    ? { kind: 'web', userId, apiKey: zoteroKey }
    : { kind: 'local' };
}

let indexed: { sources: Record<string, string>; entries: CiteEntry[] } | null =
  null;
/** The references library's entries, indexed again only when it changes. */
function libraryEntries(): CiteEntry[] {
  const { sources } = bibStore.getState();
  if (indexed?.sources !== sources)
    indexed = { sources, entries: indexLibrary(sources) };
  return indexed.entries;
}
/** Zotero suggestions while typing, paused after a failed search. */
const zoteroTypeahead = createZoteroTypeahead({
  search: searchLibrary,
  keys: () => library?.keys() ?? new Set(),
  has: (s) => entryWork(bibStore.getState().sources, s.text) !== null,
  onFailure: (status) => bibStore.setState({ status }),
});

/**
 * Do cited keys exist (ADR 0034)? Zotero is searched through the plugin
 * once connected, or in the web library once its key is entered; without
 * either there is nowhere to look (null).
 */
export const citeChecker = new CiteChecker({
  sources: () => bibStore.getState().sources,
  search: (query) => {
    const source = zoteroSource();
    if (source.kind === 'local') return zoteroPluginActions.search(query);
    return source.userId && source.apiKey
      ? searchLibrary(source, query)
      : Promise.resolve(null);
  },
  add: (item) => citationServices.add(item),
});
zoteroPluginStore.addEventListener('change', () => citeChecker.reset());

/** The first library file the document's \bibliography lists. */
function citedFile(): string {
  const { sources } = bibStore.getState();
  return (
    bibliographyFiles(documentStore.getState().source).find(
      (f) => f in sources
    ) ?? 'references'
  );
}

/** Citation typeahead and hovers for the editor (src/language/cite-services.ts). */
export const citationServices = {
  lookup(text, offset, mode) {
    // The library's index comes from the language worker (ADR 0026); built
    // here only without one, or before its first answer.
    const fromWorker = languageClient()?.entries();
    if (fromWorker) return citeLookup(fromWorker, text, offset, mode);
    return citeLookup(libraryEntries(), text, offset, mode);
  },
  zotero(typed) {
    if (!bibStore.getState().zotero.typeahead || !library)
      return Promise.resolve([]);
    return zoteroTypeahead.suggest(zoteroSource(), typed);
  },
  repairs: (text, start, end, lookup) =>
    citeChecker.repairs(text, start, end, lookup),
  async add(suggestion): Promise<AddedEntry | null> {
    if (!library) return null;
    const { key } = suggestion;
    const has = libraryEntries().find(
      (e) => e.key.toLowerCase() === key.toLowerCase()
    );
    if (has) return { key: has.key, file: has.file, added: false };
    const put = await library.addEntry(citedFile(), suggestion.text);
    zoteroTypeahead.reset();
    bibStore.setState({
      status: put.added
        ? `Added ${put.key} from Zotero to ${put.file}.bib.`
        : alreadyThere(put),
    });
    return put;
  },
} satisfies CitationServices;
