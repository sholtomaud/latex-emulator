import { BaseComponent } from '../../core/base-component.ts';
import { aiUse } from '../../ai-use/ai-use-service.ts';
import {
  blockLine,
  disclosure,
  placeStatement,
  sourceName,
  summaryLine,
} from '../../ai-use/statement.ts';
import type { AiBlock } from '../../ai-use/provenance.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import { requestEdits, requestReveal } from '../../store/editor-bridge.ts';
import { uiStore } from '../../store/ui-store.ts';
import { debounce } from '../../util/debounce.ts';
import template from './ai-use-panel.html?raw';
import style from './ai-use-panel.css?raw';

const short = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 90 ? `${one.slice(0, 89)}…` : one;
};

/**
 * The AI-use record (ADR 0040) in the Versions view: how much of the text
 * the assistant wrote, the disclosure statement, and the report.
 */
export class AiUsePanelComponent extends BaseComponent {
  static tagName = 'ai-use-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends HTMLElement>(s: string) => this.querySelector<T>(s)!;
    const write = $<HTMLButtonElement>('.ai-write');
    const statement = $('.ai-statement');
    const text = $<HTMLTextAreaElement>('.ai-text');
    const status = $('.ai-status');
    const blockTpl = $<HTMLTemplateElement>('.ai-block-template');
    const say = (message: string) => (status.textContent = message);

    let shownFor: string | null = null;
    const show = () => {
      const { documentId, source, since, blocks } = aiUse.store.getState();
      if (documentId !== shownFor) {
        shownFor = documentId;
        statement.hidden = true;
        say('');
      }
      const { explorerOpen, sideView } = uiStore.getState();
      // Counting words reads the whole document: only while it is seen.
      if (!explorerOpen || sideView !== 'versions') return;
      $('.ai-summary').textContent = summaryLine(source, blocks);
      $('.ai-blocks').hidden = !blocks.length;
      write.disabled = !blocks.length;
      $('.ai-since').textContent =
        `Recorded since ${new Date(since).toLocaleDateString(undefined, { dateStyle: 'medium' })}, in this browser only.`;
      $('.ai-list').replaceChildren(
        ...blocks.map((b) => {
          const li = blockTpl.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          this.fill(li, b, source);
          return li;
        })
      );
    };
    const showLater = debounce(show, 300);
    show();
    aiUse.store.addEventListener('change', showLater);
    uiStore.addEventListener('change', showLater);

    write.addEventListener('click', () => {
      // A redraw still waiting for a new document would close the statement.
      show();
      const { source, blocks } = aiUse.store.getState();
      text.value = disclosure(source, blocks);
      statement.hidden = false;
      say('');
      text.focus();
    });
    $('.ai-copy').addEventListener('click', () => {
      void navigator.clipboard.writeText(text.value).then(
        () => say('Copied.'),
        () => say('The browser didn’t allow copying: select the text instead.')
      );
    });
    $('.ai-add').addEventListener('click', () => {
      const edit = placeStatement(aiUse.store.getState().source, text.value);
      if (uiStore.getState().readOnly || !requestEdits([edit])) {
        say('The document can’t be edited now.');
        return;
      }
      requestReveal({
        start: edit.start,
        end: edit.start + edit.text.trimEnd().length,
      });
      say('Added to the document. Undo (Ctrl/⌘+Z) takes it out.');
    });
    $('.ai-report').addEventListener(
      'click',
      () => void workspaceActions.aiUseReport()
    );
  }

  fill(li: HTMLElement, b: AiBlock, source: string) {
    li.querySelector('.ai-quote')!.textContent =
      short(b.text) || `Deleted “${short(b.replaced)}”`;
    li.querySelector('.ai-meta')!.textContent =
      `${sourceName(b.by)}. ${blockLine(b, source)}.`;
    const button = li.querySelector<HTMLButtonElement>('.ai-block')!;
    const [first] = b.spans;
    button.disabled = !first;
    if (first)
      button.addEventListener('click', () =>
        requestReveal({ start: first.start, end: b.spans.at(-1)!.end })
      );
  }
}

if (!customElements.get(AiUsePanelComponent.tagName)) {
  customElements.define(AiUsePanelComponent.tagName, AiUsePanelComponent);
}
