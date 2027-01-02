/**
 * The app's documents, as syncing reads and writes them (ADR 0103). The
 * open document is changed in the editor, as an edit, so the caret stays
 * and nothing typed is lost. Browser wiring, covered by e2e.
 */
import { applyEdits } from '../changes/changes.ts';
import type { Change } from '../changes/changes.ts';
import { changeRecords, changes } from '../changes/changes-service.ts';
import { commentRecords, comments } from '../comments/comments-service.ts';
import { imageInfo } from '../images/header.ts';
import { documentStore } from '../store/document-store.ts';
import { SAMPLE_DOCUMENT } from '../store/sample-document.ts';
import { SAMPLE_REFERENCES } from '../store/sample-references.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { DocumentRepository, VersionRecord } from '../storage/types.ts';
import { NEW_DOCUMENT_SOURCE } from '../workspace/workspace.ts';
import { sha256Hex } from '../workspace/versions.ts';
import { syncParts } from '../workspace/workspace-service.ts';
import type { Content } from './content.ts';
import { bibDoc, bibNameOf } from './deletions.ts';
import { fromBase64Url, toBase64Url } from './keys.ts';
import type { Local, LocalDocument } from './replica.ts';
import { textEdits } from './text-merge.ts';

function parts() {
  const p = syncParts();
  if (!p) throw new Error('The documents aren’t open yet.');
  // Another tab took over the storage: nothing read or written here counts.
  if (uiStore.getState().readOnly) throw new Error('This tab is read-only.');
  return p;
}

const isOpen = (id: string) => workspaceStore.getState().activeId === id;

/** The open document's comments and changes have been read from storage. */
async function settled(id: string): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    if (
      (await comments.ready(id)) &&
      changes.isLoaded() &&
      changes.store.getState().documentId === id
    )
      return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function readTex(
  id: string,
  repo: DocumentRepository,
  save: () => Promise<boolean>
): Promise<LocalDocument | null> {
  if (isOpen(id)) {
    if (!(await settled(id)) || !(await save()))
      throw new Error('The open document couldn’t be saved.');
  }
  const doc = await repo.get(id);
  if (!doc) return null;
  const versions = await repo.listVersions(id);
  const images = (await repo.listImages()).filter((i) => i.documentId === id);
  let { source } = doc;
  let tracked: Change[];
  let threads;
  // Nothing is awaited from here for the open document, so its text, its
  // changes and its comments are of one moment.
  const now = changes.store.getState();
  if (isOpen(id) && now.documentId === id) {
    ({ source } = now);
    tracked = now.changes;
    ({ threads } = comments.store.getState());
  } else {
    const record = await changeRecords.get(id);
    tracked =
      !record || record.source === source
        ? (record?.changes ?? [])
        : applyEdits(
            record.changes,
            record.source,
            textEdits(record.source, source),
            null
          );
    threads = await commentRecords.get(id);
  }
  return {
    starter:
      !versions.length &&
      !threads.length &&
      (source === SAMPLE_DOCUMENT || source === NEW_DOCUMENT_SOURCE),
    content: {
      kind: 'tex',
      name: doc.name,
      source,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      changes: tracked,
      threads,
      images: Object.fromEntries(images.map((i) => [i.name, i.sha256])),
      labels: Object.fromEntries(
        versions.flatMap((v) => (v.label ? [[v.id, v.label]] : []))
      ),
    },
  };
}

/** Put the merged text, changes and comments in the open document. */
async function applyOpen(
  id: string,
  content: Content,
  expected: Content | null,
  save: () => Promise<boolean>
): Promise<boolean> {
  if (!(await settled(id))) return false;
  const { source } = documentStore.getState();
  if (source !== expected?.source) return false;
  const edits = textEdits(source, content.source);
  const made = changes.merge(edits, content.changes);
  if (!made) {
    // No editor to do it: the text is only shown, or still loading.
    await changeRecords.put({
      documentId: id,
      source: content.source,
      tracking: changes.store.getState().tracking,
      changes: content.changes,
      updatedAt: content.updatedAt,
    });
    await commentRecords.put({
      documentId: id,
      threads: content.threads,
      updatedAt: content.updatedAt,
    });
    documentStore.setState({ source: content.source });
    await comments.openDocument(id, content.source);
    await changes.openDocument(id, content.source);
  } else await comments.merge(content.threads);
  await changes.flush();
  return save();
}

async function applyTex(
  id: string,
  content: Content | null,
  expected: Content | null
): Promise<boolean> {
  const { repo, workspace, images, save } = parts();
  const doc = await repo.get(id);
  if (doc?.source !== expected?.source && !isOpen(id)) return false;
  if (!content) {
    if (isOpen(id) && documentStore.getState().source !== expected?.source)
      return false;
    await workspace.delete(id);
    await images.deleteDocument(id);
    return true;
  }
  if (isOpen(id)) {
    if (!(await applyOpen(id, content, expected, save))) return false;
  } else {
    await commentRecords.put({
      documentId: id,
      threads: content.threads,
      updatedAt: content.updatedAt,
    });
    await changeRecords.put({
      documentId: id,
      source: content.source,
      tracking: (await changeRecords.get(id))?.tracking ?? false,
      changes: content.changes,
      updatedAt: content.updatedAt,
    });
  }
  await repo.put({
    id,
    name: content.name,
    // The open document may have been typed in again by now.
    source: isOpen(id) ? documentStore.getState().source : content.source,
    createdAt: content.createdAt,
    updatedAt: content.updatedAt,
  });
  for (const v of await repo.listVersions(id)) {
    const label = content.labels[v.id] ?? null;
    if ((v.label ?? null) !== label) await repo.setVersionLabel(v.id, label);
  }
  await applyImages(id, content, repo);
  await workspace.refresh();
  await images.init();
  const { activeId } = workspaceStore.getState();
  if (activeId) await images.open(activeId);
  return true;
}

async function applyImages(
  id: string,
  content: Content,
  repo: DocumentRepository
) {
  const here = (await repo.listImages()).filter((i) => i.documentId === id);
  const now = Date.now();
  // Added before others go, so bytes both use are never let go of.
  for (const [name, sha256] of Object.entries(content.images)) {
    if (here.some((i) => i.name === name && i.sha256 === sha256)) continue;
    if (await repo.getImageBlob(sha256))
      await repo.putImage({
        id: `${id}/${name}`,
        documentId: id,
        name,
        sha256,
        updatedAt: now,
      });
  }
  for (const i of here)
    if (!(i.name in content.images)) await repo.deleteImage(i.id);
}

const isVersion = (v: unknown): v is VersionRecord => {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    ['id', 'documentId', 'version', 'sha256', 'source'].every(
      (k) => typeof r[k] === 'string'
    ) &&
    typeof r.createdAt === 'number' &&
    (r.label === undefined || typeof r.label === 'string')
  );
};

const TYPES = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  pdf: 'application/pdf',
} as const;

export const localDocuments: Local = {
  async list() {
    const { repo } = parts();
    return [
      ...(await repo.list()).map((d) => d.id),
      ...(await repo.listBibFiles()).map((b) => bibDoc(b.name)),
    ];
  },

  async read(doc) {
    const { repo, save } = parts();
    const name = bibNameOf(doc);
    if (name === null) return readTex(doc, repo, save);
    const file = (await repo.listBibFiles()).find((b) => b.name === name);
    return file
      ? {
          starter: file.source === SAMPLE_REFERENCES,
          content: {
            kind: 'bib',
            name,
            source: file.source,
            createdAt: 0,
            updatedAt: file.updatedAt,
            changes: [],
            threads: [],
            images: {},
            labels: {},
          },
        }
      : null;
  },

  async apply(doc, content, expected) {
    const name = bibNameOf(doc);
    if (name === null) return applyTex(doc, content, expected);
    const { repo, library } = parts();
    const file = (await repo.listBibFiles()).find((b) => b.name === name);
    if (file?.source !== expected?.source) return false;
    if (content)
      await repo.putBibFile({
        name,
        source: content.source,
        updatedAt: content.updatedAt,
      });
    else await repo.deleteBibFile(name);
    await library.init();
    return true;
  },

  async versionIds() {
    const { repo } = parts();
    const all = await Promise.all(
      (await repo.list()).map((d) => repo.listVersions(d.id))
    );
    return all.flat().map((v) => v.id);
  },

  async versions(ids) {
    const { repo } = parts();
    const all = await Promise.all(
      (await repo.list()).map((d) => repo.listVersions(d.id))
    );
    return all.flat().filter((v) => ids.includes(v.id));
  },

  async addVersions(records) {
    const { repo, workspace } = parts();
    for (const v of records) {
      if (!isVersion(v) || (await sha256Hex(v.source)) !== v.sha256) continue;
      if (!(await repo.get(v.documentId))) continue;
      const have = await repo.listVersions(v.documentId);
      if (!have.some((x) => x.id === v.id)) await repo.addVersion(v);
    }
    await workspace.refresh();
  },

  hasImage: async (sha256) =>
    (await parts().repo.getImageBlob(sha256)) !== undefined,

  async image(sha256) {
    const found = await parts().repo.getImageBlob(sha256);
    return found
      ? toBase64Url(new Uint8Array(await found.blob.arrayBuffer()))
      : null;
  },

  async addImage(sha256, data, uses) {
    const { repo, images } = parts();
    const bytes = fromBase64Url(data);
    const info = bytes && imageInfo(bytes);
    if (!bytes || !info) return;
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
    if (actual !== sha256) return;
    const blob = {
      sha256,
      blob: new Blob([bytes], { type: TYPES[info.type] }),
      info,
    };
    for (const { doc, name } of uses)
      if (await repo.get(doc))
        await repo.putImage(
          {
            id: `${doc}/${name}`,
            documentId: doc,
            name,
            sha256,
            updatedAt: Date.now(),
          },
          blob
        );
    await images.init();
    const { activeId } = workspaceStore.getState();
    if (activeId) await images.open(activeId);
  },
};
