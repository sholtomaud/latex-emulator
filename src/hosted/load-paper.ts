/** A host's paper into the stores the app reads (ADR 0101). */
import { aiUse, aiUseRecords } from '../ai-use/ai-use-service.ts';
import { kits, papers } from '../career/career-service.ts';
import { changeRecords, changes } from '../changes/changes-service.ts';
import { commentRecords, comments } from '../comments/comments-service.ts';
import { provenanceRecords } from '../provenance/provenance-service.ts';
import type { DocumentRepository } from '../storage/types.ts';
import type { Backup } from '../workspace/backup.ts';

export async function loadPaper(
  repo: DocumentRepository,
  b: Backup
): Promise<void> {
  // Anything of an earlier paper's with the same id goes first.
  for (const { id } of b.documents)
    for (const records of [comments, changes, aiUse, provenanceRecords])
      await records.forget(id);
  for (const d of b.documents) await repo.put(d);
  for (const v of b.versions) await repo.addVersion(v);
  for (const f of b.bibFiles) await repo.putBibFile(f);
  const blobs = new Map(b.blobs.map((x) => [x.sha256, x]));
  for (const i of b.images) await repo.putImage(i, blobs.get(i.sha256));
  for (const c of b.comments ?? []) await commentRecords.put(c);
  for (const c of b.changes ?? []) await changeRecords.put(c);
  for (const r of b.aiUse ?? []) await aiUseRecords.put(r);
  for (const r of b.provenance ?? []) await provenanceRecords.restore(r);
  for (const p of b.papers ?? []) await papers.restore(p);
  for (const k of b.outreach ?? []) await kits.restore(k);
}

/** What is beside the text, read again after it was replaced. */
export async function showRecords(id: string, source: string): Promise<void> {
  await comments.openDocument(id, source);
  await changes.openDocument(id, source);
  await aiUse.openDocument(id, source);
  await provenanceRecords.open(id);
}
