/**
 * The revision pack in the browser (ADR 0044): the open document and its
 * versions, printing the marked-up PDF and the letter, and the chat's
 * provider for drafts. Loaded when the dialog is first opened.
 */
import { assistant } from '../assistant/assistant-service.ts';
import { PROVIDERS } from '../assistant/providers.ts';
import { runToolLoop, withHint } from '../assistant/run-tools.ts';
import { baseText } from '../changes/changes.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { loadBstStyles } from '../render/bst-styles.ts';
import { loadLstLanguages, usesListings } from '../render/lst-languages.ts';
import { renderDocument } from '../render/render-document.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { requestPrint } from '../store/print-requests.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { downloadText } from '../util/download.ts';
import { fileNameFor } from '../workspace/names.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { revisedPassages } from './passages.ts';
import {
  CURRENT,
  MemoryRevisions,
  RevisionController,
  UNTRACKED,
  defaultBase,
} from './revision-controller.ts';
import type { RevisionStore } from './revision-controller.ts';
import { pointsFromThreads, splitReport } from './revision.ts';

let ready: Promise<RevisionStore> | null = null;
const db = () =>
  (ready ??= import('../storage/revision-db.ts')
    .then((m): Promise<RevisionStore> => m.IndexedDbRevisions.open())
    .catch(() => new MemoryRevisions()));

const documentName = () => {
  const { documents, activeId } = workspaceStore.getState();
  return documents.find((d) => d.id === activeId)?.name ?? 'document';
};

function sourceOf(version: string): string | null {
  if (version === CURRENT) return documentStore.getState().source;
  if (version === UNTRACKED) {
    const { source, changes: tracked } = changes.store.getState();
    return source === documentStore.getState().source
      ? baseText(source, tracked)
      : null;
  }
  return workspaceActions.versionSource(version);
}

const config = () =>
  assistant.config(assistant.store.getState().settings.provider);

export const revision = new RevisionController({
  store: {
    get: async (id) => (await db()).get(id),
    put: async (r) => (await db()).put(r),
    delete: async (id) => (await db()).delete(id),
    ids: async () => (await db()).ids(),
  },
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
  source: sourceOf,
  compare: async (from, to) => {
    const bstStyles = await loadBstStyles();
    const listings = usesListings(from) || usesListings(to);
    const lstLanguages = listings ? await loadLstLanguages() : {};
    const bibFiles = bibStore.getState().sources;
    const side = (source: string) => ({
      source,
      tree: renderDocument(source, {
        sources: true,
        bibFiles,
        bstStyles,
        lstLanguages,
      }).tree,
    });
    return revisedPassages(side(from), side(to));
  },
  title: (source) => renderDocument(source).title || documentName(),
  problem: () => {
    const { mayRead, settings } = assistant.store.getState();
    const provider = PROVIDERS[settings.provider];
    if (!mayRead)
      return 'To draft replies, tick “Let the assistant read this document” in the Assistant’s settings.';
    if (provider.needsKey && !config().apiKey)
      return `To draft replies, add a key for ${provider.name} in Assistant setup.`;
    return null;
  },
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

/** The versions to choose from, newest first, as [value, label]. */
export function choices(): {
  from: [string, string][];
  to: [string, string][];
} {
  const versions = workspaceStore
    .getState()
    .versions.map((v): [string, string] => [
      v.id,
      `v${v.version}${v.label ? ` (${v.label})` : ''}`,
    ]);
  const tracked = changes.store.getState().changes.length > 0;
  return {
    from: [
      ...versions,
      ...(tracked
        ? [[UNTRACKED, 'Before the tracked changes'] as [string, string]]
        : []),
    ],
    to: [[CURRENT, 'The current text'], ...versions],
  };
}

export async function openRevision(): Promise<boolean> {
  const { activeId, documents, versions } = workspaceStore.getState();
  if (!activeId) return false;
  void revision.keepOnly(documents.map((d) => d.id));
  const tracked = changes.store.getState().changes.length > 0;
  await revision.open(activeId, defaultBase(versions, tracked));
  return true;
}

export const addReport = (text: string) => revision.add(splitReport(text));

/** Comments reviewers sent back through a shared link (ADR 0031). */
export const reviewerPoints = () =>
  pointsFromThreads(comments.store.getState().threads);

const nameFor = (version: string) =>
  version === UNTRACKED
    ? 'before changes'
    : (workspaceStore.getState().versions.find((v) => v.id === version)
        ?.version ?? '');

/** Print the marked-up document (as every PDF, through the preview). */
export function printMarkedUp() {
  const { from, to } = revision.store.getState();
  const texts = revision.sources();
  if (!texts) return;
  const stem = [documentName(), 'changes since', nameFor(from)];
  if (to !== CURRENT) stem.push('to', nameFor(to));
  requestPrint({
    source: texts[1],
    compare: texts[0],
    title: fileNameFor(stem.join(' '), ''),
  });
}

const letterName = (extension: string) =>
  fileNameFor(`${documentName()} response to reviewers`, extension);

export const printLetter = () =>
  requestPrint({ source: revision.letter(), title: letterName('') });

export const downloadLetter = () =>
  downloadText(letterName('.tex'), revision.letter(), 'application/x-tex');
