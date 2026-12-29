import { BaseComponent } from '../../core/base-component.ts';
import { assistant, assistantKeys } from '../../assistant/assistant-service.ts';
import { modelName, modelReady } from '../../literature/ask-model.ts';
import type { FinderState, FoundPaper } from '../../literature/finder.ts';
import {
  libraryKey,
  paperFinder,
  setOpenAlexKey,
  targetFile,
} from '../../literature/literature-service.ts';
import { paperLink, shortNames, webUrl } from '../../literature/paper.ts';
import type { Paper } from '../../literature/paper.ts';
import { bibStore } from '../../store/bib-store.ts';
import { zoteroPluginStore } from '../../store/zotero-plugin-store.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import '../paper-recall/paper-recall.ts';
import '../full-text/full-text.ts';
import '../related-work/related-work.ts';
import { accessLinks } from '../access-links/access-links.ts';
import { workOf } from '../../literature/access/links.ts';
import template from './literature-search.html?raw';
import style from './literature-search.css?raw';

const USE_MODEL = 'literature-use-model';
const TO_ZOTERO = 'literature-to-zotero';

/** Ask a research question; add the papers it finds (ADR 0057). */
export class LiteratureSearchComponent extends BaseComponent {
  static tagName = 'literature-search';
  /** The whole list, not just the short one. */
  all = false;
  results: FoundPaper[] = [];
  papers = new WeakMap<Element, Paper>();

  constructor() {
    super(template, style);
  }

  init() {
    const question = this.querySelector<HTMLTextAreaElement>('.lit-question')!;
    const useModel = this.querySelector<HTMLInputElement>('.lit-model-input')!;
    const form = this.querySelector<HTMLFormElement>('.lit-form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.all = false;
      void paperFinder.search(
        question.value,
        useModel.checked && !useModel.disabled
      );
    });
    question.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      form.requestSubmit();
    });
    useModel.addEventListener('change', () =>
      writePref(USE_MODEL, String(useModel.checked))
    );
    // On once Zotero is connected, until the author says otherwise.
    const toZotero = this.querySelector<HTMLInputElement>('.lit-zotero-input')!;
    const showZotero = () => {
      const chosen = readPref(TO_ZOTERO);
      toZotero.checked = chosen
        ? chosen === 'true'
        : zoteroPluginStore.getState().status.state === 'connected';
      this.showLibrary();
    };
    toZotero.addEventListener('change', () => {
      writePref(TO_ZOTERO, String(toZotero.checked));
      this.showLibrary();
    });
    zoteroPluginStore.addEventListener('change', showZotero);
    showZotero();
    this.querySelector('.lit-stop')!.addEventListener('click', () =>
      paperFinder.stop()
    );
    const key = this.querySelector<HTMLInputElement>('.lit-key')!;
    this.querySelector('.lit-key-form')!.addEventListener('submit', (e) =>
      e.preventDefault()
    );
    key.addEventListener('change', () => setOpenAlexKey(key.value));
    this.querySelector('.lit-more')!.addEventListener('click', () => {
      const { length } = this.results.filter((r) => r.short);
      this.all = true;
      this.render(paperFinder.store.getState());
      this.querySelectorAll<HTMLElement>('.lit-title')[length]?.focus();
    });

    // Which model would screen, and whether it can.
    const showModel = () => {
      const ready = modelReady();
      useModel.disabled = !ready;
      useModel.checked = ready && readPref(USE_MODEL) !== 'false';
      this.querySelector('.lit-model-text')!.textContent = ready
        ? `Let ${modelName()} word the search and screen the results. It gets your question and the papers’ abstracts.`
        : `To have the results screened by ${modelName()}, add its key in Assistant setup.`;
    };
    showModel();
    assistant.store.addEventListener('change', showModel);
    assistantKeys.addEventListener('change', showModel);

    const render = () => this.render(paperFinder.store.getState());
    render();
    paperFinder.store.addEventListener('change', render);
    // "In your library" follows the library.
    bibStore.addEventListener('change', () => this.showLibrary());
  }

  render({ running, status, results, adding }: FinderState) {
    this.querySelector<HTMLElement>('.lit-stop')!.hidden = !running;
    this.querySelector('.lit-status')!.textContent = status;
    const short = results.filter((r) => r.short);
    const shown = this.all || !short.length ? results : short;
    const list = this.querySelector('.lit-results')!;
    // An Add in progress changes no paper: keep the list, and its focus.
    if (results !== this.results || list.childElementCount !== shown.length) {
      this.results = results;
      list.replaceChildren(...shown.map((r) => this.renderPaper(r)));
    }
    for (const b of this.querySelectorAll('.lit-add, .lit-add-zotero'))
      b.setAttribute('aria-disabled', String(!!adding));
    const more = this.querySelector<HTMLButtonElement>('.lit-more')!;
    const rest = results.length - shown.length;
    more.hidden = !rest;
    more.textContent = `Show ${rest} more`;
    this.showLibrary();
  }

  renderPaper({ paper, relevance, why }: FoundPaper): HTMLLIElement {
    const li = (
      this.querySelector<HTMLTemplateElement>(
        '.lit-item-template'
      )!.content.cloneNode(true) as DocumentFragment
    ).firstElementChild as HTMLLIElement;
    const title = li.querySelector<HTMLAnchorElement>('.lit-title')!;
    title.textContent = paper.title;
    const link = paperLink(paper);
    if (link) title.href = link;
    else title.tabIndex = -1; // still a place to put the focus
    li.querySelector('.lit-meta')!.textContent = [
      shortNames(paper.authors),
      paper.year,
      paper.venue,
      paper.kind,
      paper.citations === null
        ? ''
        : `cited ${paper.citations} time${paper.citations === 1 ? '' : 's'}`,
    ]
      .filter(Boolean)
      .join(' · ');
    li.querySelector<HTMLElement>('.lit-retracted')!.hidden = !paper.retracted;
    const meter = li.querySelector<HTMLMeterElement>('.lit-relevance')!;
    meter.value = relevance;
    meter.setAttribute('aria-label', 'Relevance');
    meter.title = `Relevance ${relevance} of 100`;
    li.querySelector('.lit-why')!.textContent = why;
    const abstract = li.querySelector<HTMLElement>('.lit-abstract')!;
    abstract.hidden = !paper.abstract;
    abstract.querySelector('p')!.textContent = paper.abstract;
    this.papers.set(li, paper);
    li.append(accessLinks(workOf(paper), webUrl(paper.openAccess)));
    li.querySelector('.lit-add')!.addEventListener(
      'click',
      () => void paperFinder.add(paper, this.toZotero)
    );
    li.querySelector('.lit-add-zotero')!.addEventListener(
      'click',
      () => void paperFinder.addToZotero(paper)
    );
    return li;
  }

  get toZotero(): boolean {
    return this.querySelector<HTMLInputElement>('.lit-zotero-input')!.checked;
  }

  /** Papers already in the library say so instead of offering Add. */
  showLibrary() {
    if (!this.results.length) return;
    const file = targetFile();
    const { inZotero } = paperFinder.store.getState();
    for (const li of this.querySelectorAll('.lit-item')) {
      const paper = this.papers.get(li)!;
      const key = libraryKey(paper);
      const add = li.querySelector<HTMLButtonElement>('.lit-add')!;
      add.hidden = !!key;
      add.setAttribute('aria-label', `Add “${paper.title}” to ${file}.bib`);
      li.querySelector('.lit-have')!.textContent = key
        ? `In your library: \\citep{${key}}`
        : '';
      const zotero = li.querySelector<HTMLButtonElement>('.lit-add-zotero')!;
      zotero.hidden = !key || !this.toZotero || inZotero.includes(paper);
      zotero.setAttribute('aria-label', `Add “${paper.title}” to Zotero`);
    }
  }
}

if (!customElements.get(LiteratureSearchComponent.tagName)) {
  customElements.define(
    LiteratureSearchComponent.tagName,
    LiteratureSearchComponent
  );
}
