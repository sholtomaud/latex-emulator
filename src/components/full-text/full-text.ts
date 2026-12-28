import { BaseComponent } from '../../core/base-component.ts';
import {
  accessStore,
  setAccess,
} from '../../literature/access/access-service.ts';
import { libraryWorks } from '../../literature/access/links.ts';
import type { Access, LibraryWork } from '../../literature/access/links.ts';
import { asciiFold } from '../../references/keys.ts';
import { bibStore } from '../../store/bib-store.ts';
import { accessLinks } from '../access-links/access-links.ts';
import template from './full-text.html?raw';
import style from './full-text.css?raw';

/** Works listed at once; the filter finds the others. */
const SHOWN = 20;

const PROBLEMS: Record<keyof Access, string> = {
  resolver: 'The link resolver needs a web address, starting with https://.',
  proxy: 'EZproxy needs a web address, starting with https://.',
  email: 'That is not an email address.',
};

const fold = (s: string) => asciiFold(s).toLowerCase();

/** The library's works and the ways to their full text (ADR 0059). */
export class FullTextComponent extends BaseComponent {
  static tagName = 'full-text';

  constructor() {
    super(template, style);
  }

  init() {
    const form = this.querySelector<HTMLFormElement>('.full-form')!;
    const input = (name: keyof Access) =>
      form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    const fields = Object.keys(PROBLEMS) as (keyof Access)[];
    const access = accessStore.getState();
    for (const f of fields) input(f).value = access[f];
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const wrong = setAccess({
        resolver: input('resolver').value,
        proxy: input('proxy').value,
        email: input('email').value,
      });
      for (const f of fields)
        input(f).setAttribute('aria-invalid', String(f === wrong));
      this.querySelector('.full-status')!.textContent = wrong
        ? PROBLEMS[wrong]
        : 'Saved in this browser.';
      if (wrong) input(wrong).focus();
    });

    const details = this.querySelector('details')!;
    // Nothing is listed while it is closed: libraries can be large.
    const render = () => {
      if (details.open) this.render();
    };
    details.addEventListener('toggle', render);
    this.querySelector('.full-filter')!.addEventListener('input', render);
    bibStore.addEventListener('change', render);
  }

  render() {
    const words = fold(
      this.querySelector<HTMLInputElement>('.full-filter')!.value
    )
      .split(/\s+/)
      .filter(Boolean);
    const works = libraryWorks(bibStore.getState().sources).filter((w) => {
      const about = fold(`${w.key} ${w.authors} ${w.year} ${w.title}`);
      return words.every((word) => about.includes(word));
    });
    this.querySelector('.full-works')!.replaceChildren(
      ...works.slice(0, SHOWN).map((w) => this.renderWork(w))
    );
    const rest = works.length - SHOWN;
    this.querySelector('.full-rest')!.textContent = !works.length
      ? 'No works found.'
      : rest > 0
        ? `And ${rest} more: filter to find them.`
        : '';
  }

  renderWork(w: LibraryWork): HTMLElement {
    const li = (
      this.querySelector<HTMLTemplateElement>(
        '.full-item-template'
      )!.content.cloneNode(true) as DocumentFragment
    ).firstElementChild as HTMLElement;
    li.querySelector('.full-title')!.textContent = w.title || w.key;
    li.querySelector('.full-meta')!.textContent = [w.authors, w.year, w.journal]
      .filter(Boolean)
      .join(' · ');
    li.append(accessLinks(w));
    return li;
  }
}

if (!customElements.get(FullTextComponent.tagName)) {
  customElements.define(FullTextComponent.tagName, FullTextComponent);
}
