/**
 * A co-author's Word file in the browser (ADR 0045): find the export it came
 * from, and add their edits as tracked changes and their comments as
 * threads. Loaded when a .docx is imported.
 */
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { documentStore } from '../store/document-store.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { unzip } from '../util/zip.ts';
import type { Workspace } from '../workspace/workspace.ts';
import { exportedText } from './docx.ts';
import { exportOf, notify, openExports } from './docx-service.ts';
import { readWord } from './reader.ts';
import { importMessage, importWord } from './word-import.ts';

async function addFrom(w: Workspace, file: File): Promise<string> {
  const word = readWord(await unzip(new Uint8Array(await file.arrayBuffer())));
  const record = word.exportId
    ? await openExports()
        .then((db) => db.get(word.exportId!))
        .catch(() => undefined)
    : undefined;
  const documentId = record?.documentId ?? workspaceStore.getState().activeId;
  const named = () =>
    workspaceStore.getState().documents.find((d) => d.id === documentId);
  if (!documentId || !named())
    return 'The document this Word file came from isn’t in this browser.';
  if (workspaceStore.getState().activeId !== documentId)
    await w.open(documentId);
  if (!(await comments.ready(documentId))) return '';
  const { source } = documentStore.getState();
  const result = importWord(
    record ?? { source, ...exportedText(await exportOf(source)) },
    word,
    source
  );
  if (!result)
    return `“${file.name}” doesn’t look like a copy of “${named()!.name}”. Open the document it was made from, then import it again.`;

  // Comments first: the edits then move them along.
  const threads = await comments.addThreads(result.threads);
  const byHand = await comments.addThreads(result.byHand);
  if (
    result.changes.length &&
    !changes.importChanges(
      result.changes.map((c) => ({ ...c, at: c.at ?? Date.now() }))
    )
  )
    return 'The changes could not be made: the document can’t be edited just now.';
  if (result.changes.length || threads || byHand)
    uiStore.setState({ explorerOpen: true, sideView: 'comments' });
  return importMessage(named()!.name, result, { threads, byHand }, !!record);
}

export async function importWordFile(w: Workspace, file: File): Promise<void> {
  let status: string;
  try {
    status = await addFrom(w, file);
  } catch (e) {
    status = `“${file.name}” could not be read: ${e instanceof Error ? e.message : String(e)}`;
  }
  workspaceStore.setState({ importStatus: status });
  notify(status);
}
