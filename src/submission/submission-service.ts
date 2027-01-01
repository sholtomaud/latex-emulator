import { loadBstStyles } from '../render/bst-styles.ts';
import { ImageUrls } from '../render/image-urls.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { withHostFigures, withHostFiles } from '../store/host-figures.ts';
import { imageStore } from '../store/image-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { downloadBlob } from '../util/download.ts';
import { zip } from '../util/zip.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { buildArxivPackage, buildVenuePackage } from './arxiv-package.ts';
import type { ArxivInput, ArxivPackage } from './arxiv-package.ts';
import { anonymousCopy } from './anonymous-copy.ts';
import { checkPack } from './check-pack.ts';
import { coverLetter } from './cover-letter.ts';
import type { Finding } from './finding.ts';
import { measurePages } from './measure.ts';
import { frontMatter } from './outline.ts';
import type { SubmissionPack } from './pack.ts';
import { findPack } from './packs/index.ts';
import { preflight } from './preflight.ts';

/**
 * Browser wiring for submission packages (ADR 0037, ADR 0047): the open
 * document, its figures and the references library, from the stores.
 * Nothing is sent anywhere; the author uploads the zip.
 */

export interface SubmissionReport {
  /** The venue's pack; null is arXiv. */
  pack: SubmissionPack | null;
  package: ArxivPackage;
  findings: Finding[];
}

const openDocument = () => {
  const { activeId, documents } = workspaceStore.getState();
  return documents.find((d) => d.id === activeId);
};

const venueKey = (id: string) => `submission-venue:${id}`;

/** The venue last chosen for the open document: a pack's id, or 'arxiv'. */
export function chosenVenue(): string {
  const doc = openDocument();
  const id = doc && readPref(venueKey(doc.id));
  return id && findPack(id) ? id : 'arxiv';
}

export function chooseVenue(id: string): void {
  const doc = openDocument();
  if (doc) writePref(venueKey(doc.id), id);
}

/** The open document, its figures and the library; null when none is open. */
export async function submissionInput(): Promise<ArxivInput | null> {
  const doc = openDocument();
  if (!doc) return null;
  const { files } = imageStore.getState();
  const { source } = documentStore.getState();
  return {
    name: doc.name,
    source,
    bibFiles: bibStore.getState().sources,
    images: await withHostFiles(
      source,
      await Promise.all(
        Object.entries(files).map(async ([name, { blob }]) => ({
          name,
          bytes: new Uint8Array(await blob.arrayBuffer()),
        }))
      )
    ),
    bstStyles: await loadBstStyles(),
  };
}

/** Build the open document's package and check it; null when none is open. */
export async function submissionReport(
  venue: string
): Promise<SubmissionReport | null> {
  const input = await submissionInput();
  if (!input) return null;
  const pack = findPack(venue) ?? null;
  if (!pack)
    return {
      pack,
      package: buildArxivPackage(input),
      findings: preflight(input),
    };
  const highlights = pack.highlights
    ? (frontMatter(input.source).highlights ?? [])
    : [];
  return {
    pack,
    package: buildVenuePackage(input, pack.id, highlights),
    findings: checkPack(pack, {
      ...input,
      measured: needsLayout(pack, input.source)
        ? await measure(input, pack)
        : undefined,
    }),
  };
}

/** Only a limit in pages or lines needs the document laid out. */
const needsLayout = (pack: SubmissionPack, source: string) =>
  !!pack.pages ||
  pack.sections.some((s) => s.maxPages || s.maxLines) ||
  /%\s*limit:.*\d\s*(page|line)/i.test(source);

async function measure(input: ArxivInput, pack: SubmissionPack) {
  const urls = new ImageUrls();
  try {
    return await measurePages(
      {
        source: input.source,
        bibFiles: input.bibFiles,
        images: withHostFigures(urls.update(imageStore.getState())),
      },
      pack.pages?.layout
    );
  } finally {
    urls.clear();
  }
}

export async function downloadPackage(pack: ArxivPackage): Promise<void> {
  downloadBlob(
    pack.fileName,
    new Blob([await zip(pack.files, new Date())], { type: 'application/zip' })
  );
}

/** Put a finding's text into the document, as one step to undo. */
export const applyFix = (fix: NonNullable<Finding['fix']>): boolean =>
  requestEdits([fix.edit]);

/** Start a cover letter from the open paper, as a document of its own. */
export async function draftCoverLetter(pack: SubmissionPack): Promise<void> {
  const doc = openDocument();
  if (!doc) return;
  await workspaceActions.createFrom(
    `Cover letter for ${doc.name}`,
    coverLetter(documentStore.getState().source, pack.name)
  );
}

/** The open paper without its authors' names, as a document of its own. */
export async function makeAnonymousCopy(): Promise<void> {
  const doc = openDocument();
  if (!doc) return;
  const venue = chosenVenue();
  await workspaceActions.createFrom(
    `Anonymous copy of ${doc.name}`,
    anonymousCopy(documentStore.getState().source),
    { withImages: true }
  );
  chooseVenue(venue);
}
