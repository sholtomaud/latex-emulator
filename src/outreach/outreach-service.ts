/**
 * The communication kit in the browser (ADR 0062): the open document, its
 * DOI, and the chat's model for a document it may read. Loaded when the
 * kit is first opened.
 */
import { assistant } from '../assistant/assistant-service.ts';
import { kits } from '../career/career-service.ts';
import { graphicReferences } from '../images/references.ts';
import { askModel, modelName, modelReady } from '../literature/ask-model.ts';
import { provenanceRecords } from '../provenance/provenance-service.ts';
import { documentStore } from '../store/document-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { frontMatter } from '../submission/outline.ts';
import { downloadText } from '../util/download.ts';
import { fileNameFor } from '../workspace/names.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { toCheck } from './draft.ts';
import { Kit, paperLink } from './kit.ts';
import { beamer, visualAbstract } from './make.ts';

const source = () => documentStore.getState().source;
export const link = () => paperLink(provenanceRecords.store.getState().record);

export const kit = new Kit({
  kits,
  now: () => Date.now(),
  source,
  link,
  problem: () => {
    if (!assistant.store.getState().mayRead)
      return 'To have a draft written, tick “Let the assistant read this document” in the Assistant’s settings.';
    return modelReady()
      ? null
      : `To have a draft written, add a key for ${modelName()} in Assistant setup.`;
  },
  ask: askModel,
});

const documentName = () => {
  const { activeId, documents } = workspaceStore.getState();
  return documents.find((d) => d.id === activeId)?.name ?? 'document';
};

export async function openKit(): Promise<string | null> {
  const { activeId, documents } = workspaceStore.getState();
  if (!activeId) return null;
  void kits.keepOnly(documents.map((d) => d.id));
  await kit.open(activeId);
  return documentName();
}

export const check = (text: string) => toCheck(text, source(), link());

/** The visual abstract as a new document, with the paper's images. */
export async function makeVisual(text: string): Promise<void> {
  const [figure = ''] = graphicReferences(source()).names;
  await workspaceActions.createFrom(
    `${documentName()} visual abstract`,
    visualAbstract(text, {
      authors: frontMatter(source()).authors,
      link: link(),
      figure,
    }),
    { withImages: true }
  );
}

export function downloadSlides(text: string): void {
  const { title, authors } = frontMatter(source());
  downloadText(
    fileNameFor(`${documentName()} slides`, '.tex'),
    beamer(text, { title: title || documentName(), authors }),
    'application/x-tex'
  );
}
