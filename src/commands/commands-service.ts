/**
 * The commands' host in the browser (ADR 0053): the open document and its
 * editor, comments, tracked changes, the references library, Zotero, and
 * the findings the editor shows.
 */
import { aiUse } from '../ai-use/ai-use-service.ts';
import type { AiSource } from '../ai-use/provenance.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { analyze } from '../latex/analyze.ts';
import { paperIndex } from '../literature/recall/recall-service.ts';
import { currentKeyEdits } from '../references/duplicates.ts';
import { lookupReference } from '../references/lookup.ts';
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { loadBstStyles } from '../render/bst-styles.ts';
import { renderDocument } from '../render/render-document.ts';
import { bibStore } from '../store/bib-store.ts';
import { diagnosticsFor } from '../store/diagnostics-merge.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdit } from '../store/editor-bridge.ts';
import { previewDocument } from '../preview-window/preview-window.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import {
  citationServices,
  citeChecker,
  mergeReferences,
  workspaceActions,
} from '../workspace/workspace-service.ts';
import type { CommandHost, PreparedEdit } from './host.ts';
import { measureLayout } from './measure-layout.ts';

/** The findings follow an edit within this, or are reported incomplete. */
const FINDINGS_MS = 4000;

const findingsNow = (source: string) =>
  diagnosticsFor(diagnosticsStore.getState(), source);

/** Wait until the preview and the language worker have both seen the text. */
function settled(source: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (findingsNow(source)) return resolve(true);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      diagnosticsStore.removeEventListener('change', look);
      resolve(ok);
    };
    const look = () => {
      if (findingsNow(source)) done(true);
    };
    const timer = setTimeout(() => done(false), FINDINGS_MS);
    diagnosticsStore.addEventListener('change', look);
  });
}

const measure = () =>
  measureLayout(
    previewDocument().querySelector<HTMLIFrameElement>('latex-preview iframe')
      ?.contentDocument
  );

/** Who the AI-use record says wrote it (ADR 0040). */
const source = (by: string): AiSource | null =>
  by ? { provider: 'agent', model: by } : null;

const noted = ({ intent }: Pick<PreparedEdit, 'intent'>, by: string) =>
  [by, intent].filter(Boolean).join(': ');

export const appHost: CommandHost = {
  document() {
    const { activeId, documents } = workspaceStore.getState();
    const open = documents.find((d) => d.id === activeId);
    return open
      ? { name: open.name, source: documentStore.getState().source }
      : null;
  },
  comments,
  citations: citeChecker,
  bibFiles: () => bibStore.getState().sources,
  lookup: (input) =>
    lookupReference(input, {
      fetch: (...args) => fetch(...args),
      today: new Date(),
      taken: new Set(citeChecker.search('', Infinity).map((e) => e.key)),
    }),
  async addEntry(key, text) {
    const put = await citationServices.add({
      key,
      text,
      authors: '',
      year: '',
      title: '',
    });
    if (!put) throw new Error('The references library isn’t open yet.');
    if (put.added)
      bibStore.setState({ status: `Added ${put.key} to ${put.file}.bib.` });
    return put;
  },
  async mergeReferences(pair, by) {
    const done = await mergeReferences(pair);
    if (typeof done === 'string') return done;
    // One at a time, from the last: each edit moves what follows it.
    const edits = currentKeyEdits(
      documentStore.getState().source,
      bibStore.getState().sources
    );
    for (const edit of edits.toReversed())
      changes.suggest({
        ...edit,
        author: 'assistant',
        note: noted({ intent: 'The key its merged reference has now.' }, by),
      });
    return done;
  },
  zotero: (name, args) => zoteroPluginActions.callTool(name, args),
  recall: (query, limit) => paperIndex.recall(query, limit),
  suggest(edit, by) {
    if (uiStore.getState().readOnly) return null;
    const { start, end, text } = edit;
    const made = aiUse.record({ by: source(by), via: 'edit' }, () =>
      changes.suggest({
        start,
        end,
        text,
        author: 'assistant',
        note: noted(edit, by),
      })
    );
    return made ? changes.store.getState().focus : null;
  },
  edit: (edit, by) =>
    requestEdit({
      start: edit.start,
      end: edit.end,
      text: edit.text,
      author: 'assistant',
      by: source(by),
      note: noted(edit, by),
    }),
  async findings(source) {
    const complete = await settled(source);
    return {
      diagnostics: findingsNow(source) ?? analyze(source).diagnostics,
      complete,
    };
  },
  render: async (source) =>
    renderDocument(source, {
      bibFiles: bibStore.getState().sources,
      bstStyles: await loadBstStyles(),
    }).tree,
  layout: measure,
  async saveVersion(bump) {
    const before = workspaceStore.getState().versions;
    await workspaceActions.saveVersion(bump);
    const { versions } = workspaceStore.getState();
    const made = versions.find((v) => !before.some((b) => b.id === v.id));
    if (made) return { version: made.version, created: true };
    const latest = versions.toSorted((a, b) => b.createdAt - a.createdAt)[0];
    return latest ? { version: latest.version, created: false } : null;
  },
};
