/**
 * What a host keeps of a paper (ADR 0101): its text and .bib files as they
 * are, and everything that goes with them (versions, comments, tracked
 * changes, images, other documents, but not the author's CV) in the backup's format (ADR 0019),
 * which is versioned and checked when it is read. The text and the .bib
 * files are left out of the second part, so there is one copy of each. Pure.
 */
import type { LatexPaper } from '../embed/api.ts';
import { imageInfo } from '../images/header.ts';
import { backupFiles, readBackup } from '../workspace/backup.ts';
import type { Backup, WorkspaceSnapshot } from '../workspace/backup.ts';

const MIME = { png: 'image/png', jpeg: 'image/jpeg', pdf: 'application/pdf' };

/** `name`: what the host calls the paper, when the author hasn't renamed it. */
export function toPaper(
  s: WorkspaceSnapshot,
  paperId: string,
  name: string
): LatexPaper {
  const paper = s.documents.find((d) => d.id === paperId);
  if (!paper) throw new Error('The paper isn’t here.');
  const others = s.documents.filter((d) => d !== paper);
  const kept: WorkspaceSnapshot = {
    ...s,
    // First, which is how it is known when it is read.
    documents: [
      { ...paper, source: '', updatedAt: paper.createdAt },
      ...others,
    ],
    bibFiles: [],
    // The person's, not the paper's: a host may pass the paper on.
    profile: null,
    // Kept for every document that was ever opened.
    comments: s.comments
      ?.filter((c) => c.threads.length)
      // When they were last saved, which is every time.
      .map((c) => ({ ...c, updatedAt: 0 })),
    changes: s.changes?.filter((c) => c.tracking || c.changes.length),
  };
  const something =
    others.length ||
    paper.name !== name ||
    s.versions.length ||
    s.images.length ||
    kept.comments?.length ||
    kept.changes?.length ||
    s.aiUse?.length ||
    s.provenance?.length ||
    s.papers?.length ||
    s.outreach?.length;
  const [manifest] = backupFiles(kept, 0);
  return {
    id: paperId,
    name,
    source: paper.source,
    bibFiles: Object.fromEntries(s.bibFiles.map((b) => [b.name, b.source])),
    workspace: something ? new TextDecoder().decode(manifest.bytes) : null,
    images: Object.fromEntries(
      s.blobs.map(({ sha256, bytes }) => {
        const info = imageInfo(bytes);
        return [
          sha256,
          new Blob([bytes as Uint8Array<ArrayBuffer>], {
            type: info ? MIME[info.type] : '',
          }),
        ];
      })
    ),
  };
}

/**
 * The workspace with its first document called `id`. A host that copies a
 * paper gives the copy an id of its own, and the chats and permissions kept
 * here by document (ADR 0102) must not be shared by the two; so the other
 * documents get new ids too, the same ones each time.
 */
function called(b: Backup, id: string): Backup {
  const from = b.documents[0].id;
  if (from === id) return b;
  const ids = new Map(b.documents.map((d) => [d.id, `${id}:${d.id}`]));
  ids.set(from, id);
  const to = (old: string) => ids.get(old) ?? old;
  const move = <T extends { documentId: string }>(records: T[] = []) =>
    records.map((r) => ({ ...r, documentId: to(r.documentId) }));
  return {
    ...b,
    documents: b.documents.map((d) => ({ ...d, id: to(d.id) })),
    versions: move(b.versions),
    images: move(b.images).map((i) => ({
      ...i,
      id: `${i.documentId}/${i.name}`,
    })),
    comments: move(b.comments),
    changes: move(b.changes),
    aiUse: move(b.aiUse),
    provenance: move(b.provenance),
    papers: b.papers?.map((p) => ({ ...p, id: to(p.id) })),
    outreach: move(b.outreach),
  };
}

/**
 * The paper as a workspace, the paper first. `problem`: what goes with the
 * text couldn't be read (it is damaged, or from a newer version of the app),
 * so only the text is here, and the host's copy must be left as it is.
 */
export async function fromPaper(
  p: LatexPaper,
  now: number
): Promise<{ backup: Backup; problem: boolean }> {
  const bibFiles = Object.entries(p.bibFiles).map(([name, source]) => ({
    name,
    source,
    updatedAt: now,
  }));
  if (p.workspace !== null) {
    const files = [
      {
        path: 'workspace.json',
        bytes: new TextEncoder().encode(p.workspace),
      },
    ];
    for (const [sha, blob] of Object.entries(p.images))
      files.push({
        path: `blobs/${sha}`,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
    const read = await readBackup(files);
    if (read.ok && read.backup.documents.length) {
      const [paper, ...others] = read.backup.documents;
      const documents = [
        { ...paper, source: p.source, updatedAt: now },
        ...others,
      ];
      return {
        backup: called({ ...read.backup, documents, bibFiles }, p.id),
        problem: false,
      };
    }
  }
  return {
    backup: {
      createdAt: now,
      documents: [
        {
          id: p.id,
          name: p.name,
          source: p.source,
          createdAt: now,
          updatedAt: now,
        },
      ],
      versions: [],
      bibFiles,
      images: [],
      blobs: [],
    },
    problem: p.workspace !== null,
  };
}
