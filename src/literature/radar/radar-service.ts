/**
 * The related-work radar in the browser (ADR 0058): the open document, the
 * open indexes, and the chat's model for a document it may read.
 */
import { assistant } from '../../assistant/assistant-service.ts';
import { documentStore } from '../../store/document-store.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import { askModel, modelName, modelReady } from '../ask-model.ts';
import { indexKeys } from '../literature-service.ts';
import { Radar } from './radar.ts';

export const radar = new Radar({
  source: () => documentStore.getState().source,
  fetch: (url, init) => fetch(url, init),
  keys: indexKeys,
  modelProblem: () => {
    if (!assistant.store.getState().mayRead)
      return 'To have them compared with your draft, tick “Let the assistant read this document” in the Assistant’s settings.';
    return modelReady()
      ? null
      : `To have them compared with your draft, add a key for ${modelName()} in Assistant setup.`;
  },
  model: modelName,
  ask: askModel,
  now: () => Date.now(),
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  readPref,
  writePref,
});

// The workspace names the open document before its text reaches the editor.
const follow = () => {
  const { activeId, activeSource } = workspaceStore.getState();
  if (activeId) radar.follow(activeId, activeSource);
};
follow();
workspaceStore.addEventListener('change', follow);
documentStore.addEventListener('change', () => radar.documentEdited());
