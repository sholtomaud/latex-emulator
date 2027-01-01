import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { hostFigures } from '../../store/host-figures.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import type { DiagnosticsState } from '../../store/diagnostics-store.ts';
import { diagnosticsFor } from '../../store/diagnostics-merge.ts';
import type { LatexEditor } from '../../language/monaco.ts';
import { citationServices } from '../../workspace/workspace-service.ts';
import {
  caretStore,
  editorBridge,
  editorRequests,
} from '../../store/editor-bridge.ts';
import type {
  EditRequest,
  InsertRequest,
  RevealRequest,
} from '../../store/editor-bridge.ts';
import {
  askAboutSelection,
  assistant,
  proposals,
} from '../../assistant/assistant-service.ts';
import {
  acceptedSuggestion,
  inlineSuggester,
} from '../../assistant/inline-service.ts';
import { aiUse } from '../../ai-use/ai-use-service.ts';
import { comments } from '../../comments/comments-service.ts';
import type { CommentsState } from '../../comments/comments-controller.ts';
import { isShown } from '../../comments/margin-view.ts';
import { authorLabel } from '../../comments/threads.ts';
import { changes } from '../../changes/changes-service.ts';
import type { ChangesState } from '../../changes/changes-controller.ts';
import type { TextEdit } from '../../changes/changes.ts';
import {
  ZETTEL_TYPE,
  useZettel,
  zettels,
} from '../../zettels/zettels-service.ts';
import {
  attachText,
  cardsOf,
  placeNow,
} from '../review-margin/review-margin.ts';
import { convertPaste } from '../../convert/paste.ts';
import { htmlTree } from '../../convert/dom-tree.ts';
import {
  lockEditor,
  scrollLock,
} from '../../scroll-lock/scroll-lock-service.ts';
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
    const cards = cardsOf('editor');
    const { createLatexEditor } = await import('../../language/monaco.ts');
    this.editor = createLatexEditor(
      host,
      documentStore.getState().source,
      (source) => documentStore.setState({ source }),
      citationServices,
      {
        // A host's figures, in \includegraphics{…} (ADR 0101).
        figures: () => hostFigures.getState().figures,
        onSelection: (selection) => editorBridge.setState({ selection }),
        onAskAboutSelection: askAboutSelection,
        // Comments follow every edit (ADR 0025).
        onEdits: (edits, { replaced, ...how }) => {
          const source = this.editor?.getValue() ?? '';
          const moved = edits.map((e) => ({
            offset: e.start,
            removed: e.end - e.start,
            inserted: e.text.length,
          }));
          if (replaced) {
            comments.sourceReplaced(source);
            changes.sourceReplaced(source, how.version);
            aiUse.sourceReplaced(source, how.version);
            // The assistant's proposed edits (ADR 0034) wait for the
            // document store to have the new text.
            queueMicrotask(() => proposals.relocate());
            return;
          }
          comments.applyEdits(moved, source);
          proposals.applyEdits(moved);
          changes.applyEdits(edits, source, how);
          // Which text a model wrote (ADR 0040).
          aiUse.applyEdits(edits, source, how, {
            suggested: acceptedSuggestion,
            offered: () => assistant.offered(),
          });
        },
        onLayout: () => {
          cards.relayout();
          scrollLock.changed();
        },
        onScroll: (top) => {
          cards.scrolledTo(top);
          scrollLock.scrolled('editor');
        },
        onAddComment: (range) => {
          comments.startComment(range);
          // In the margin when there is room (ADR 0035), else the side bar.
          if (!placeNow())
            uiStore.setState({ explorerOpen: true, sideView: 'comments' });
        },
        // AI inline suggestions (ADR 0036).
        suggestInline: (text, offset, signal) =>
          inlineSuggester.suggest(text, offset, signal),
        onSuggestionDismissed: () => inlineSuggester.dismiss(),
        convertPaste: (data) => this.convertPaste(data),
        onCaret: (offset) => {
          caretStore.setState({ offset });
          changes.caretAt(offset);
          const at = comments.store
            .getState()
            .threads.find(
              (t) =>
                isShown(t) && t.anchor.start <= offset && offset <= t.anchor.end
            );
          if (at && at.id !== comments.store.getState().focus)
            comments.focus(at.id);
        },
      }
    );
    const showComments = ({ threads, focus }: CommentsState) =>
      this.editor?.setComments(
        threads.filter(isShown).map((t) => ({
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
    changes.sourceReplaced(this.editor.getValue(), this.editor.version());
    aiUse.sourceReplaced(this.editor.getValue(), this.editor.version());
    attachText('editor', this.editor, this);
    lockEditor(this.editor, host);
    const showChanges = (s: ChangesState) => {
      // Mid-switch, the editor still has the last document's text.
      if (this.editor?.getValue() !== s.source) return;
      this.editor.setChanges(
        s.changes.map((c) => ({
          start: c.start,
          end: c.end,
          old: c.old,
          author: c.author,
          focused: c.group === s.focus,
          hover: `${authorLabel(c)} changed this.${c.note ? `\n${c.note}` : ''}${c.old ? `\nIt was: ${c.old}` : ''}`,
        }))
      );
    };
    showChanges(changes.store.getState());
    changes.store.addEventListener('change', ((e: CustomEvent<ChangesState>) =>
      showChanges(e.detail)) as EventListener);
    editorRequests.addEventListener('edits', ((e: CustomEvent<TextEdit[]>) => {
      if (this.editor?.edit(e.detail)) e.preventDefault();
    }) as EventListener);
    editorRequests.addEventListener('reveal', ((
      e: CustomEvent<RevealRequest>
    ) => this.editor?.reveal(e.detail)) as EventListener);
    editorRequests.addEventListener('focus', () => this.editor?.focus());
    editorRequests.addEventListener('action', ((e: CustomEvent<string>) =>
      this.editor?.run(e.detail)) as EventListener);
    // The assistant's Insert (ADR 0023); refused while the tab is read-only.
    editorRequests.addEventListener('insert', ((
      e: CustomEvent<InsertRequest>
    ) => {
      const { editor } = this;
      if (!editor || uiStore.getState().readOnly) return;
      const { text, by } = e.detail;
      aiUse.record({ by, via: 'insert' }, () => {
        // While tracking, it is recorded as the assistant's (ADR 0035).
        if (changes.store.getState().tracking)
          changes.edit({
            ...editor.selection(),
            text,
            author: 'assistant',
            role: 'chat',
          });
        else editor.insert(text);
      });
    }) as EventListener);
    // An edit the author applied from the chat (ADR 0034).
    editorRequests.addEventListener('edit', ((e: CustomEvent<EditRequest>) => {
      const { editor } = this;
      if (uiStore.getState().readOnly || !editor) return;
      aiUse.record({ by: e.detail.by, via: 'edit' }, () => {
        // While tracking, it is recorded as the assistant's (ADR 0035).
        if (changes.store.getState().tracking) {
          if (changes.edit(e.detail)) e.preventDefault();
          return;
        }
        editor.replace(e.detail);
        e.preventDefault();
      });
    }) as EventListener);
    this.takeZettels(host);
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

  /** A zettel dropped on the text becomes a cited paragraph (ADR 0070). */
  takeZettels(host: HTMLElement) {
    const carries = (e: DragEvent) =>
      e.dataTransfer?.types.includes(ZETTEL_TYPE);
    // Before Monaco, which would put its plain text at the caret.
    const take = { capture: true };
    host.addEventListener(
      'dragover',
      (e) => {
        if (!carries(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer!.dropEffect = 'copy';
      },
      take
    );
    host.addEventListener(
      'drop',
      (e) => {
        if (!carries(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const key = e.dataTransfer!.getData(ZETTEL_TYPE);
        const z = zettels.store.getState().zettels.find((x) => x.key === key);
        const offset = this.editor?.offsetAt(e.clientX, e.clientY);
        if (z)
          void useZettel(z, offset ?? this.value.length).then(
            (problem) => problem && this.notice(problem)
          );
      },
      take
    );
  }

  noticeTimer = 0;

  notice(text: string) {
    const notice = this.querySelector<HTMLElement>('.paste-notice')!;
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (notice.hidden = true), 8000);
  }

  /** Word, Google Docs, web pages and Markdown paste as LaTeX (ADR 0030). */
  convertPaste(data: DataTransfer): string | null {
    const html = data.getData('text/html');
    const result = convertPaste({
      types: Array.from(data.types),
      text: data.getData('text/plain'),
      ...(html ? { html, tree: htmlTree(html) } : {}),
    });
    if (!result) return null;
    this.notice(
      `Pasted from ${result.from} as LaTeX. Undo (Ctrl/⌘+Z) to get the plain text instead.`
    );
    return result.latex;
  }
}

if (!customElements.get(LatexEditorComponent.tagName)) {
  customElements.define(LatexEditorComponent.tagName, LatexEditorComponent);
}
