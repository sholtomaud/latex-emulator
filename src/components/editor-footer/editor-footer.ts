import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import { diagnosticsFor } from '../../store/diagnostics-merge.ts';
import { caretStore, editorBridge } from '../../store/editor-bridge.ts';
import { createPositionMap } from '../../language/positions.ts';
import { documentStats } from '../../stats/document-stats.ts';
import type { DocumentStats } from '../../stats/document-stats.ts';
import { countItems, problemItems } from '../../stats/footer.ts';
import type { FooterItem } from '../../stats/footer.ts';
import { languageClient } from '../../workers/language-service.ts';
import { debounce } from '../../util/debounce.ts';
import template from './editor-footer.html?raw';
import style from './editor-footer.css?raw';

const COUNT_MS = 200;

/** Counted in the language worker, or here when there is none. */
const count = async (text: string): Promise<DocumentStats> =>
  (await languageClient()?.count(text)) ?? documentStats(text);

/**
 * The line under the editor (#230): what the document holds, its errors and
 * warnings, and where the cursor is.
 */
export class EditorFooterComponent extends BaseComponent {
  static tagName = 'editor-footer';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = (s: string) => this.querySelector<HTMLElement>(s)!;
    const show = (host: HTMLElement, items: FooterItem[]) =>
      host.replaceChildren(
        ...items.map(({ text, title }) => {
          const item = document.createElement('span');
          item.textContent = text;
          item.title = title;
          return item;
        })
      );

    let stats: DocumentStats | null = null;
    let selected: number | null = null;
    const showCounts = () => {
      if (stats) show($('.counts'), countItems(stats, selected));
    };
    const countDocument = debounce(async () => {
      const { source } = documentStore.getState();
      const counted = await count(source);
      if (documentStore.getState().source !== source) return;
      stats = counted;
      showCounts();
    }, COUNT_MS);
    const countSelection = debounce(async () => {
      const text = editorBridge.getState().selection?.text;
      const counted = text ? (await count(text)).words : null;
      if (editorBridge.getState().selection?.text !== text) return;
      selected = counted;
      showCounts();
    }, COUNT_MS);
    countDocument();
    documentStore.addEventListener('change', countDocument);
    editorBridge.addEventListener('change', countSelection);

    const showProblems = () => {
      // Null while they are for other text: keep what there is.
      const found = diagnosticsFor(
        diagnosticsStore.getState(),
        documentStore.getState().source
      );
      if (found) show($('.problems'), problemItems(found));
    };
    showProblems();
    diagnosticsStore.addEventListener('change', showProblems);

    const showCaret = () => {
      const { lineNumber, column } = createPositionMap(
        documentStore.getState().source
      ).toPosition(caretStore.getState().offset);
      $('.caret').textContent = `Ln ${lineNumber}, Col ${column}`;
    };
    showCaret();
    for (const store of [caretStore, documentStore])
      store.addEventListener('change', showCaret);
  }
}

if (!customElements.get(EditorFooterComponent.tagName)) {
  customElements.define(EditorFooterComponent.tagName, EditorFooterComponent);
}
