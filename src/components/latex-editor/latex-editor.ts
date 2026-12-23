import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import type { DiagnosticsState } from '../../store/diagnostics-store.ts';
import { diagnosticsFor } from '../../store/diagnostics-merge.ts';
import type { LatexEditor } from '../../language/monaco.ts';
import { citationServices } from '../../workspace/workspace-service.ts';
import { editorBridge, editorRequests } from '../../store/editor-bridge.ts';
import type { EditRequest } from '../../store/editor-bridge.ts';
import {
  askAboutSelection,
  proposals,
} from '../../assistant/assistant-service.ts';
import { inlineSuggester } from '../../assistant/inline-service.ts';
import { comments } from '../../comments/comments-service.ts';
import type { CommentsState } from '../../comments/comments-controller.ts';
import { authorLabel } from '../../comments/threads.ts';
import { convertPaste } from '../../convert/paste.ts';
import { htmlTree } from '../../convert/dom-tree.ts';
import template from './latex-editor.html?raw';
import style from './latex-editor.css?raw';

/**
 * The LaTeX source editor: Monaco, loaded lazily so the app shell and preview
 * appear before the editor's (large) code arrives. Reads and writes
 * `documentStore.source`; shows `diagnosticsStore` as markers.
 */
export class LatexEditorComponent extends BaseComponent {
  static tagName = 'latex-editor';
  editor: LatexEditor | null = null;

  constructor() {
    super(template, style);
  }

  /** The current source text (also used by tests and future features). */
  get value(): string {
    return this.editor?.getValue() ?? documentStore.getState().source;
  }

  async init() {
    const host = this.querySelector<HTMLElement>('.host')!;
    const { createLatexEditor } = await import('../../language/monaco.ts');
    this.editor = createLatexEditor(
      host,
      documentStore.getState().source,
      (source) => documentStore.setState({ source }),
      citationServices,
      {
        onSelection: (selection) => editorBridge.setState({ selection }),
        onAskAboutSelection: askAboutSelection,
        // Comments follow every edit (ADR 0025).
        onEdits: (edits, replaced) => {
          const source = this.editor?.getValue() ?? '';
          if (replaced) comments.sourceReplaced(source);
          else comments.applyEdits(edits, source);
          // So do the assistant's proposed edits (ADR 0034). After a
          // wholesale change they wait for the document store to have it.
          if (replaced) queueMicrotask(() => proposals.relocate());
          else proposals.applyEdits(edits);
        },
        onAddComment: (range) => {
          comments.startComment(range);
          uiStore.setState({ explorerOpen: true, sideView: 'comments' });
        },
        // AI inline suggestions (ADR 0036).
        suggestInline: (text, offset, signal) =>
          inlineSuggester.suggest(text, offset, signal),
        onSuggestionDismissed: () => inlineSuggester.dismiss(),
        convertPaste: (data) => this.convertPaste(data),
        onCaret: (offset) => {
          const at = comments.store
            .getState()
            .threads.find(
              (t) =>
                t.status === 'open' &&
                t.anchor.start <= offset &&
                offset <= t.anchor.end &&
                !comments.isLost(t)
            );
          if (at && at.id !== comments.store.getState().focus)
            comments.focus(at.id);
        },
      }
    );
    const showComments = ({ threads, focus }: CommentsState) =>
      this.editor?.setComments(
        threads
          .filter((t) => t.status === 'open' && !comments.isLost(t))
          .map((t) => ({
            start: t.anchor.start,
            end: t.anchor.end,
            focused: t.id === focus,
            hover: t.messages
              .map((m) => `${authorLabel(m)}: ${m.text}`)
              .join('\n'),
          }))
      );
    showComments(comments.store.getState());
    comments.store.addEventListener('change', ((
      e: CustomEvent<CommentsState>
    ) => showComments(e.detail)) as EventListener);
    editorRequests.addEventListener('reveal', ((
      e: CustomEvent<{ start: number; end: number }>
    ) => this.editor?.reveal(e.detail)) as EventListener);
    // The assistant's Insert (ADR 0023); refused while the tab is read-only.
    editorRequests.addEventListener('insert', ((e: CustomEvent<string>) => {
      if (!uiStore.getState().readOnly) this.editor?.insert(e.detail);
    }) as EventListener);
    // An edit the author applied from the chat (ADR 0034).
    editorRequests.addEventListener('edit', ((e: CustomEvent<EditRequest>) => {
      if (uiStore.getState().readOnly || !this.editor) return;
      this.editor.replace(e.detail);
      e.preventDefault();
    }) as EventListener);
    host.removeAttribute('data-loading');
    // A tab whose edits can no longer be saved stops taking them (ADR 0019).
    const lock = ({ readOnly }: UiState) => this.editor?.setReadOnly(readOnly);
    lock(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) =>
      lock(e.detail)) as EventListener);

    // Another document was opened: show its text.
    documentStore.addEventListener('change', ((e: CustomEvent) => {
      const { source } = e.detail as { source: string };
      if (this.editor && this.editor.getValue() !== source)
        this.editor.setValue(source);
    }) as EventListener);

    const show = (state: DiagnosticsState) => {
      if (!this.editor) return;
      const text = this.editor.getValue();
      const diagnostics = diagnosticsFor(state, text);
      if (diagnostics) this.editor.setDiagnostics(text, diagnostics);
    };
    show(diagnosticsStore.getState());
    diagnosticsStore.addEventListener('change', ((
      e: CustomEvent<DiagnosticsState>
    ) => show(e.detail)) as EventListener);
  }

  noticeTimer = 0;

  /** Word, Google Docs, web pages and Markdown paste as LaTeX (ADR 0030). */
  convertPaste(data: DataTransfer): string | null {
    const html = data.getData('text/html');
    const result = convertPaste({
      types: Array.from(data.types),
      text: data.getData('text/plain'),
      ...(html ? { html, tree: htmlTree(html) } : {}),
    });
    if (!result) return null;
    const notice = this.querySelector<HTMLElement>('.paste-notice')!;
    notice.textContent = `Pasted from ${result.from} as LaTeX. Undo (Ctrl/⌘+Z) to get the plain text instead.`;
    notice.hidden = false;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (notice.hidden = true), 8000);
    return result.latex;
  }
}

if (!customElements.get(LatexEditorComponent.tagName)) {
  customElements.define(LatexEditorComponent.tagName, LatexEditorComponent);
}
