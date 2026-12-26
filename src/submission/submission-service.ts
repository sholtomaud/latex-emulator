import { loadBstStyles } from '../render/bst-styles.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { imageStore } from '../store/image-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { downloadBlob } from '../util/download.ts';
import { zip } from '../util/zip.ts';
import { buildArxivPackage } from './arxiv-package.ts';
import type { ArxivInput, ArxivPackage } from './arxiv-package.ts';
import { preflight } from './preflight.ts';
import type { Finding } from './preflight.ts';

/**
 * Browser wiring for submission packages (ADR 0037): the open document,
 * its figures and the references library, from the stores. Nothing is sent
 * anywhere; the author uploads the zip to arXiv.
 */

export interface ArxivReport {
  package: ArxivPackage;
  findings: Finding[];
}

/** Build the open document's package and check it; null when none is open. */
export async function arxivReport(): Promise<ArxivReport | null> {
  const { activeId, documents } = workspaceStore.getState();
  const doc = documents.find((d) => d.id === activeId);
  if (!doc) return null;
  const input: ArxivInput = {
    name: doc.name,
    source: documentStore.getState().source,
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
  };
  return { package: buildArxivPackage(input), findings: preflight(input) };
}

export async function downloadPackage(pack: ArxivPackage): Promise<void> {
  downloadBlob(
    pack.fileName,
    new Blob([await zip(pack.files, new Date())], { type: 'application/zip' })
  );
}
