import { BaseComponent } from '../../core/base-component.ts';
import {
  currentKeyEdits,
  findDuplicates,
} from '../../references/duplicates.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import { debounce } from '../../util/debounce.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './bib-duplicates.html?raw';
import style from './bib-duplicates.css?raw';

const LISTED = 3;

/**
 * Under the .bib files (ADR 0100): the works one of them has twice, to
 * merge, and the document's citations by a key from before a merge.
 */
export class BibDuplicatesComponent extends BaseComponent {
  static tagName = 'bib-duplicates';
  /** What was found in these files: a big library takes a moment. */
  found: { sources: Record<string, string>; works: string[][] } | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    const on = (button: string, act: () => unknown) =>
      this.querySelector(button)!.addEventListener('click', () => void act());
    on('.merge', () => workspaceActions.mergeDuplicates());
    on('.update', () => workspaceActions.updateCitations());
    on('.undo', () => workspaceActions.undoMerge());
    this.render();
    const later = debounce(() => this.render(), 300);
    bibStore.addEventListener('change', later);
    documentStore.addEventListener('change', later);
  }

  render() {
    const { sources, canUndoMerge } = bibStore.getState();
    const { source } = documentStore.getState();
    if (this.found?.sources !== sources)
      this.found = {
        sources,
        works: Object.entries(sources).flatMap(([file, text]) =>
          findDuplicates(text).map(({ keep, drop }) => [
            `${file}.bib`,
            [...new Set([keep, ...drop].map((e) => e.key))].join(' and '),
          ])
        ),
      };
    const { works } = this.found;
    const files = [...new Set(works.map(([file]) => file))].join(', ');
    const listed = works.slice(0, LISTED).map(([, keys]) => keys);
    if (works.length > LISTED) listed.push('…');
    this.show(
      '.twice',
      works.length &&
        `${works.length === 1 ? '1 work is' : `${works.length} works are`} in ${files} more than once: ${listed.join('; ')}.`
    );
    const old = currentKeyEdits(source, sources).length;
    this.show(
      '.old',
      old &&
        `${old === 1 ? '1 citation uses' : `${old} citations use`} a key from before a merge. ${old === 1 ? 'It still works' : 'They still work'} here.`
    );
    this.querySelector<HTMLElement>('.undo')!.hidden = !canUndoMerge;
  }

  show(notice: string, text: string | 0) {
    const el = this.querySelector<HTMLElement>(notice)!;
    el.hidden = !text;
    el.querySelector('.bib-notice-text')!.textContent = text || '';
  }
}

if (!customElements.get(BibDuplicatesComponent.tagName)) {
  customElements.define(BibDuplicatesComponent.tagName, BibDuplicatesComponent);
}
