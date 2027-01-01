import { loadBstStyles } from '../render/bst-styles.ts';
import { loadLstLanguages, usesListings } from '../render/lst-languages.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { withHostFiles } from '../store/host-figures.ts';
import { imageStore } from '../store/image-store.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { downloadBlob } from '../util/download.ts';
import { WordExports } from '../storage/word-exports-db.ts';
import { buildDocx, exportedText } from './docx.ts';
import type { DocxInput } from './docx.ts';

/**
 * Browser wiring for the Word download (ADR 0038): what the preview is
 * showing, as a .docx. Loaded when first asked for.
 */

const NOTICE_MS = 10_000;
const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A notice that goes away by itself, unless another has replaced it. */
export function notify(notice: string) {
  uiStore.setState({ notice });
  setTimeout(() => {
    if (uiStore.getState().notice === notice) uiStore.setState({ notice: '' });
  }, NOTICE_MS);
}

let exportsDb: Promise<WordExports> | null = null;
export const openExports = () => (exportsDb ??= WordExports.open());

/** What a download of `source` would be made from, now. */
export async function exportOf(source: string): Promise<DocxInput> {
  const { documents, activeId } = workspaceStore.getState();
  return {
    name: documents.find((d) => d.id === activeId)?.name ?? '',
    source,
    bibFiles: bibStore.getState().sources,
    images: await withHostFiles(
      source,
      await Promise.all(
        Object.entries(imageStore.getState().files).map(
          async ([name, { blob }]) => ({
            name,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })
        )
      )
    ),
    bstStyles: await loadBstStyles(),
    lstLanguages: usesListings(source) ? await loadLstLanguages() : {},
    now: new Date(),
  };
}

/** Remember what the file holds, for when it comes back (ADR 0045). */
async function remember(exportId: string, input: DocxInput): Promise<void> {
  const { documents, activeId } = workspaceStore.getState();
  if (!activeId) return;
  try {
    await (
      await openExports()
    ).put(
      {
        id: exportId,
        documentId: activeId,
        at: input.now.getTime(),
        source: input.source,
        ...exportedText(input),
      },
      documents.map((d) => d.id)
    );
  } catch (error) {
    // Without it, the file is compared with the document as it is then.
    console.warn('The Word export could not be remembered.', error);
  }
}

export async function downloadWord(): Promise<void> {
  try {
    const exportId = crypto.randomUUID();
    const input = await exportOf(documentStore.getState().source);
    const docx = await buildDocx({ ...input, exportId });
    await remember(exportId, input);
    downloadBlob(docx.fileName, new Blob([docx.bytes], { type: DOCX_TYPE }));
    notify(
      docx.leftOut.length
        ? `The Word file has only the names of these figures: ${docx.leftOut.join(', ')}. Word needs a PNG or JPEG of each in Images.`
        : 'When your co-author sends the Word file back, use Import in the Explorer: their edits and comments are added to this document.'
    );
  } catch (error) {
    console.error('The Word download failed.', error);
    notify('The Word file could not be made. Your document is unchanged.');
  }
}
