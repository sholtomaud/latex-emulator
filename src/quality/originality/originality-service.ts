/** The originality check in the browser (ADR 0064). */
import { comments } from '../../comments/comments-service.ts';
import { indexKeys } from '../../literature/literature-service.ts';
import { radar } from '../../literature/radar/radar-service.ts';
import { paperIndex } from '../../literature/recall/recall-service.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import { Originality } from './originality.ts';

export const originality = new Originality({
  document: () => ({
    id: comments.store.getState().documentId ?? '',
    source: documentStore.getState().source,
  }),
  sources: () => bibStore.getState().sources,
  papers: () => paperIndex.papers(),
  related: () => radar.store.getState().found.map((f) => f.paper),
  comments,
  fetch: (url, init) => fetch(url, init),
  keys: indexKeys,
  pause: () => new Promise((resolve) => setTimeout(resolve)),
});

const follow = () => {
  const { documentId } = comments.store.getState();
  if (documentId) originality.documentChanged(documentId);
};
follow();
comments.store.addEventListener('change', follow);
