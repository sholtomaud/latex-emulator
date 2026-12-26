import { loadBstStyles } from '../render/bst-styles.ts';
import { loadLstLanguages, usesListings } from '../render/lst-languages.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { imageStore } from '../store/image-store.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { downloadBlob } from '../util/download.ts';
import { buildDocx } from './docx.ts';

/**
 * Browser wiring for the Word download (ADR 0038): what the preview is
 * showing, as a .docx. Loaded when first asked for.
 */

const NOTICE_MS = 10_000;
const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** A notice that goes away by itself, unless another has replaced it. */
function notify(notice: string) {
  uiStore.setState({ notice });
  setTimeout(() => {
    if (uiStore.getState().notice === notice) uiStore.setState({ notice: '' });
  }, NOTICE_MS);
}

export async function downloadWord(): Promise<void> {
  try {
    const { source } = documentStore.getState();
    const { documents, activeId } = workspaceStore.getState();
    const docx = await buildDocx({
      name: documents.find((d) => d.id === activeId)?.name ?? '',
      source,
      bibFiles: bibStore.getState().sources,
      images: await Promise.all(
        Object.entries(imageStore.getState().files).map(
          async ([name, { blob }]) => ({
            name,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })
        )
      ),
      bstStyles: await loadBstStyles(),
      lstLanguages: usesListings(source) ? await loadLstLanguages() : {},
      now: new Date(),
    });
    downloadBlob(docx.fileName, new Blob([docx.bytes], { type: DOCX_TYPE }));
    if (docx.leftOut.length)
      notify(
        `The Word file has only the names of these figures: ${docx.leftOut.join(', ')}. Word needs a PNG or JPEG of each in Images.`
      );
  } catch (error) {
    console.error('The Word download failed.', error);
    notify('The Word file could not be made. Your document is unchanged.');
  }
}
