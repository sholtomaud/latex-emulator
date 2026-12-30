/**
 * Zettels in the browser (ADR 0070): the plugin's answers, the links in
 * IndexedDB (in memory when that is unavailable), the open document, and
 * putting a zettel into its text.
 */
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { documentStore } from '../store/document-store.ts';
import {
  requestEdit,
  requestEdits,
  requestReveal,
} from '../store/editor-bridge.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';
import { citeChecker } from '../workspace/workspace-service.ts';
import { INBOX_TAG } from '../../zotero-plugin/src/protocol.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';
import { MemoryDone } from './backfill.ts';
import type { DoneStore } from './backfill.ts';
import { draftParagraph, insertionAt } from './draft.ts';
import { bodyRange } from './links.ts';
import { LLM_TAG } from './tags.ts';
import { MemoryLinks, ZettelsController } from './zettels-controller.ts';
import type { LinkStore } from './zettels-controller.ts';

type ZettelStore = LinkStore & { done: DoneStore };
let ready: Promise<ZettelStore> | null = null;
/** This feature's storage; backfill-service.ts keeps its progress there. */
export const db = () =>
  (ready ??= import('./zettels-db.ts')
    .then((m): Promise<ZettelStore> => m.IndexedDbLinks.open())
    .catch(() => Object.assign(new MemoryLinks(), { done: new MemoryDone() })));

export const zettels = new ZettelsController({
  list: () => zoteroPluginActions.zettels(),
  call: (name, args) => zoteroPluginActions.callTool(name, args),
  reject: (key) => zoteroPluginActions.rejectZettel(key),
  links: {
    get: async (id) => (await db()).get(id),
    put: async (id, l) => (await db()).put(id, l),
    delete: async (id) => (await db()).delete(id),
  },
});

/** What a drag from the Zettels view carries: the zettel's key. */
export const ZETTEL_TYPE = 'application/x-latex-emulator-zettel';

/** A model wrote it, and the author hasn't made it theirs. */
const byModel = (z: ZettelNode) =>
  z.tags.some((t) => t === INBOX_TAG || t === LLM_TAG);

/**
 * The zettel as a cited paragraph after the one at `offset`, linked to it.
 * Works it cites are added to the references. Returns what to tell the
 * author, '' when there is nothing.
 */
export async function useZettel(
  z: ZettelNode,
  offset: number
): Promise<string> {
  const { activeId } = workspaceStore.getState();
  if (!activeId || uiStore.getState().readOnly)
    return 'The document can’t be edited now.';
  if (offset < bodyRange(documentStore.getState().source).start)
    return 'Put the caret where it should go in the text first.';
  const paragraph = draftParagraph(z, documentStore.getState().source);
  const missing = await citeChecker.ensure(paragraph);
  if (workspaceStore.getState().activeId !== activeId)
    return 'Another document was opened meanwhile, so nothing was added.';
  const { source } = documentStore.getState();
  const { at, ...edit } = insertionAt(source, offset, paragraph);
  const made = byModel(z)
    ? // In the record of AI use (ADR 0040), and a suggestion while tracking.
      requestEdit({
        ...edit,
        author: 'assistant',
        by: null,
        note: `Zettel ${z.id}`,
      })
    : requestEdits([edit]);
  if (!made) return 'The document can’t be edited now.';
  zettels.textChanged(activeId, documentStore.getState().source);
  zettels.linkParagraph(z, at);
  requestReveal({ start: at, end: at + paragraph.length });
  return missing.length
    ? `It cites ${missing.join(', ')}, which couldn’t be added to your references.`
    : '';
}

/** Follow the open document; forget a deleted one's links. */
let known = new Set<string>();
function follow({ activeId, activeSource, documents }: WorkspaceStoreState) {
  if (activeId && activeId !== zettels.store.getState().documentId)
    void zettels.openDocument(activeId, activeSource);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void zettels.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', () =>
  follow(workspaceStore.getState())
);
documentStore.addEventListener('change', () => {
  const { activeId } = workspaceStore.getState();
  if (activeId) zettels.textChanged(activeId, documentStore.getState().source);
});
addEventListener('pagehide', () => void zettels.flush());
