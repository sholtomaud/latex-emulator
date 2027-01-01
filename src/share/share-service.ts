/**
 * Share for feedback in the browser (ADR 0031): make a review link for the
 * open document, and take a reviewer's comments back from a reply link.
 * The pure parts are share-link.ts and review.ts.
 */
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { shareStore } from '../store/share-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { comments } from '../comments/comments-service.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { siteUrl } from '../util/site.ts';
import { uiStore } from '../store/ui-store.ts';
import { decodeReply, encodeShare, readFragment } from './share-link.ts';
import {
  importReview,
  importSummary,
  reviewLink,
  shareMessage,
  sharedDocument,
} from './review.ts';

export async function createShareLink(): Promise<void> {
  const { activeId, documents } = workspaceStore.getState();
  if (!activeId) return;
  const name = documents.find((d) => d.id === activeId)?.name ?? 'document';
  const doc = sharedDocument({
    id: activeId,
    name,
    source: documentStore.getState().source,
    bibSources: bibStore.getState().sources,
  });
  const site = new URL(siteUrl());
  const link = reviewLink(site.origin, site.pathname, await encodeShare(doc));
  let copied = false;
  try {
    await navigator.clipboard.writeText(link);
    copied = true;
  } catch {
    // No clipboard permission: the link is shown to copy by hand.
  }
  shareStore.setState({ link, status: shareMessage(link.length, copied) });
}

/** The app was opened from a reviewer's reply link: add their comments. */
export async function importReplyLink(): Promise<void> {
  const fragment = readFragment(location.hash);
  if (!fragment.startsWith('comments=')) return;
  // Once read, the comments leave the address bar (and a reload).
  history.replaceState(history.state, '', location.pathname + location.search);
  await importReply(fragment);
}

/**
 * Add the comments in a reply link's fragment to the document they are on.
 * In another app (ADR 0101) the author pastes the link, which would open
 * the published app.
 */
export async function importReply(fragment: string): Promise<void> {
  const reply = await decodeReply(fragment);
  const show = (status: string) => {
    shareStore.setState({ status });
    uiStore.setState({ explorerOpen: true, sideView: 'comments' });
  };
  if (!reply) {
    show('That reply link is damaged or incomplete; ask for it again.');
    return;
  }
  const { documents, activeId } = workspaceStore.getState();
  if (!documents.some((d) => d.id === reply.id)) {
    show(
      `Those comments are on “${reply.name}”, which isn’t in this browser. Open the link where you shared it from.`
    );
    return;
  }
  if (activeId !== reply.id) await workspaceActions.open(reply.id);
  if (!(await comments.ready(reply.id))) return;
  const source = documentStore.getState().source;
  const { items, unmatched } = importReview(source, reply.comments);
  const added = await comments.addReview(reply.reviewer, items);
  show(importSummary(reply.reviewer, reply.name, added, unmatched));
}

// A link is for one document: forget it when another is opened.
let shownFor = workspaceStore.getState().activeId;
workspaceStore.addEventListener('change', () => {
  const { activeId } = workspaceStore.getState();
  if (activeId === shownFor) return;
  shownFor = activeId;
  if (shareStore.getState().link) shareStore.setState({ link: '', status: '' });
});
