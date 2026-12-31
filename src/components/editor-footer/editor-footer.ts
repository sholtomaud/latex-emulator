import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import { diagnosticsFor } from '../../store/diagnostics-merge.ts';
import {
  caretStore,
  editorBridge,
  requestEdits,
} from '../../store/editor-bridge.ts';
import { createPositionMap } from '../../language/positions.ts';
import { documentStats } from '../../stats/document-stats.ts';
import type { DocumentStats } from '../../stats/document-stats.ts';
import { goalEdit } from '../../stats/goal.ts';
import { countItems, problemItems, wordsItem } from '../../stats/footer.ts';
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

    const words = this.querySelector<HTMLButtonElement>('.words')!;
    let stats: DocumentStats | null = null;
    let selected: number | null = null;
    const showCounts = () => {
      if (!stats) return;
      const { text, title, over } = wordsItem(stats, selected);
      // Only its words change: it may have the focus.
      words.textContent = text;
      words.title = title;
      words.classList.toggle('over', over);
      words.hidden = false;
      show($('.counts'), countItems(stats));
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

    this.connectGoal(words, () => stats);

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

  /** The word count opens a small form that sets the goal (#240). */
  connectGoal(words: HTMLButtonElement, stats: () => DocumentStats | null) {
    const form = this.querySelector<HTMLFormElement>('.goal')!;
    const input = form.querySelector('input')!;
    const remove = form.querySelector<HTMLButtonElement>('.goal-remove')!;
    const said = form.querySelector<HTMLElement>('.goal-said')!;
    const open = (yes: boolean) => {
      form.hidden = !yes;
      words.setAttribute('aria-expanded', String(yes));
    };
    const close = () => {
      open(false);
      words.focus();
    };
    const set = (goal: number | null) => {
      const edit = goalEdit(documentStore.getState().source, goal);
      if (edit && !requestEdits([edit]))
        said.textContent = 'The document can’t be edited now.';
      else close();
    };
    words.addEventListener('click', () => {
      if (!form.hidden) return close();
      const goal = stats()?.goal;
      const own = goal?.kind === 'goal';
      input.value = own ? String(goal.words) : '';
      remove.hidden = !own;
      said.textContent = '';
      open(true);
      input.select();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      set(input.valueAsNumber);
    });
    remove.addEventListener('click', () => set(null));
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    });
    // Gone when you go elsewhere; the word count closes it itself.
    form.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as Node | null;
      if (to && to !== words && !form.contains(to)) open(false);
    });
  }
}

if (!customElements.get(EditorFooterComponent.tagName)) {
  customElements.define(EditorFooterComponent.tagName, EditorFooterComponent);
}
