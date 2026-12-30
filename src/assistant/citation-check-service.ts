/**
 * The citation checker in the browser (ADR 0039): the open document, the
 * references library, Zotero through the paired plugin, and the chat's
 * provider and model, for a document the author let it read. The claims
 * already checked are kept, as hashes, beside the reviewer's.
 */
import { CitationChecks } from './review/citation-checks.ts';
import { MemoryReviewed } from './review/review-controller.ts';
import type { ReviewedStore } from './review/review-controller.ts';
import { PROVIDERS } from './providers.ts';
import { runToolLoop, withHint } from './run-tools.ts';
import { assistant } from './assistant-service.ts';
import { comments } from '../comments/comments-service.ts';
import type { CommentsState } from '../comments/comments-controller.ts';
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';

let ready: Promise<ReviewedStore> | null = null;
const checked = () =>
  (ready ??= import('../storage/reviewed-db.ts')
    .then((m) => m.IndexedDbReviewed.open() as Promise<ReviewedStore>)
    .catch(() => new MemoryReviewed()));

const config = () =>
  assistant.config(assistant.store.getState().settings.provider);

export const citationChecks = new CitationChecks({
  document: () => ({
    id: comments.store.getState().documentId ?? '',
    source: documentStore.getState().source,
  }),
  sources: () => bibStore.getState().sources,
  comments,
  checked: {
    get: async (id) => (await checked()).get(id),
    put: async (id, keys) => (await checked()).put(id, keys),
    delete: async (id) => (await checked()).delete(id),
  },
  problem: () => {
    const { mayRead, settings } = assistant.store.getState();
    const provider = PROVIDERS[settings.provider];
    if (!mayRead)
      return 'To check claims too, tick “Let the assistant read this document” in the Assistant’s settings.';
    if (provider.needsKey && !config().apiKey)
      return `To check claims too, add a key for ${provider.name} in Assistant setup.`;
    return null;
  },
  zotero: (name, args) => zoteroPluginActions.callTool(name, args),
  fetch: (url, init) => fetch(url, init),
  ask: async (system, content, signal) => {
    const r = await runToolLoop({
      cfg: config(),
      system,
      history: [{ role: 'user', content }],
      tools: null,
      fetch: (url, init) => fetch(url, init),
      signal,
    });
    if (r.error) throw new Error(withHint(r.error));
    const last = r.history.at(-1);
    return last?.role === 'assistant' ? last.content : '';
  },
});

const follow = ({ documentId }: CommentsState) => {
  if (documentId) citationChecks.documentChanged(documentId);
};
follow(comments.store.getState());
comments.store.addEventListener('change', ((e: CustomEvent<CommentsState>) =>
  follow(e.detail)) as EventListener);
