import { chooseVenue } from '../submission/submission-service.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { documentText } from './document-text.ts';
import { addMatrix, responseDocument } from './matrix.ts';
import type { Requirement } from './requirements.ts';

/**
 * Browser wiring for tenders (ADR 0072): read the buyer's files, start a
 * response, or add the matrix to the open document. The files stay here.
 */

/** The files' text, and what couldn't be read. */
export async function readTender(
  files: File[]
): Promise<{ text: string; problems: string[] }> {
  const texts: string[] = [];
  const problems: string[] = [];
  for (const file of files)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      texts.push((await documentText(file.name, bytes)).trim());
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  return { text: texts.join('\n\n'), problems };
}

export async function startResponse(
  title: string,
  requirements: Requirement[]
): Promise<void> {
  await workspaceActions.createFrom(
    `Response to ${title}`,
    responseDocument(title, requirements)
  );
  chooseVenue('tender');
}

/** One step to undo; false when the document can't be edited here. */
export function addToDocument(requirements: Requirement[]): boolean {
  const { source } = documentStore.getState();
  if (!requestEdits(addMatrix(source, requirements))) return false;
  chooseVenue('tender');
  return true;
}
