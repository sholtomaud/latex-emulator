import { byNeed, summary } from '../../archive/link-check.ts';
import {
  currentLinks,
  keepCopy,
  linkCheck,
  toKeep,
} from '../../archive/link-service.ts';
import type { CitedLink } from '../../archive/links.ts';
import { copiesAddress, isoDay, saveAddress } from '../../archive/wayback.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import { requestInsert } from '../../store/editor-bridge.ts';
import { debounce } from '../../util/debounce.ts';
import template from './cited-links.html?raw';
import style from './cited-links.css?raw';

/** The web links the document cites, and their archived copies (ADR 0061). */
export class CitedLinksComponent extends BaseComponent {
  static tagName = 'cited-links';
  links: CitedLink[] = [];

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  init() {
    this.$('.links-check').addEventListener(
      'click',
      () => void linkCheck.check(this.links.map((l) => l.url))
    );
    this.$('.links-stop').addEventListener('click', () => linkCheck.stop());
    this.$('.links-keep-all').addEventListener('click', async () => {
      for (const link of this.links) if (toKeep(link)) await keepCopy(link);
    });
    // Nothing is read until the list is opened.
    const details = this.$<HTMLDetailsElement>('.links');
    const read = () => {
      if (!details.open) return;
      this.links = currentLinks();
      this.show();
    };
    details.addEventListener('toggle', read);
    const later = debounce(read, 500);
    documentStore.addEventListener('change', later);
    bibStore.addEventListener('change', read);
    linkCheck.store.addEventListener('change', () => this.show());
  }

  show() {
    const { left, results } = linkCheck.store.getState();
    const { links } = this;
    const check = this.$<HTMLButtonElement>('.links-check');
    check.textContent = `Check ${links.length === 1 ? 'the link' : `all ${links.length} links`}`;
    check.disabled = left > 0;
    check.hidden = !links.length;
    this.$('.links-none').hidden = links.length > 0;
    this.$('.links-stop').hidden = !left;
    this.$('.links-keep-all').hidden =
      left > 0 || links.filter(toKeep).length < 2;
    this.$('.links-status').textContent = left
      ? `Checking: ${left} to go…`
      : summary(links, results);
    const focused = this.querySelector(':focus');
    const at = focused?.closest<HTMLElement>('.links-item')?.dataset.url;
    this.$('.links-list').replaceChildren(
      ...byNeed(links, results).map((l) => this.item(l))
    );
    // The list is made anew: keep the keyboard where it was.
    if (focused && at)
      [...this.querySelectorAll<HTMLElement>('.links-item')]
        .find((li) => li.dataset.url === at)
        ?.querySelector<HTMLElement>(`.${focused.classList[1]}`)
        ?.focus();
  }

  item(link: CitedLink): HTMLElement {
    const li = (
      this.$<HTMLTemplateElement>('.links-item-template').content.cloneNode(
        true
      ) as DocumentFragment
    ).firstElementChild as HTMLElement;
    const { url, entries, inText } = link;
    li.dataset.url = url;
    const part = <T extends HTMLElement>(cls: string) =>
      li.querySelector<T>(cls)!;
    const result = linkCheck.store.getState().results[url];
    const page = part<HTMLAnchorElement>('.links-url');
    page.href = url;
    page.textContent = url;
    part('.links-where').textContent = [
      ...entries.map((e) => e.key),
      ...(inText ? ['in the text'] : []),
    ].join(', ');

    const kept = entries.find((e) => e.archiveUrl);
    const copy = part<HTMLAnchorElement>('.links-copy');
    const point = (href: string, text: string) => {
      copy.href = href;
      copy.textContent = text;
    };
    part('.links-life').textContent =
      result?.life === 'gone' ? 'No longer works' : '';
    part('.links-said').textContent = !result
      ? ''
      : result.problem ||
        [
          ...(result.life === 'unknown'
            ? ['Couldn’t tell if it still works: open it to see.']
            : []),
          ...(result.copy ? [] : ['Never archived.']),
        ].join(' ');
    if (result?.copy)
      point(result.copy.url, `Copy of ${isoDay(result.copy.at)}`);
    else if (kept)
      point(kept.archiveUrl, `Copy in your references, ${kept.archiveDate}`);
    else if (result?.life === 'gone')
      point(copiesAddress(url), 'Look for older copies');

    const save = part<HTMLAnchorElement>('.links-save');
    save.href = saveAddress(url);
    save.textContent = result?.copy ? 'Save a new copy' : 'Save a copy';
    // There is nothing left to save.
    save.hidden = result?.life === 'gone';
    const act = (cls: string, on: boolean, run: () => unknown) => {
      const button = part<HTMLButtonElement>(cls);
      button.hidden = !on;
      button.setAttribute('aria-label', `${button.textContent.trim()}: ${url}`);
      button.addEventListener('click', () => void run());
    };
    save.setAttribute('aria-label', `${save.textContent}: ${url}`);
    act('.links-again', !!result, () => linkCheck.check([url]));
    act('.links-keep', toKeep(link), () => keepCopy(link));
    act('.links-insert', inText && !!result?.copy, () =>
      requestInsert(`\\url{${result!.copy!.url}}`, null)
    );
    return li;
  }
}

if (!customElements.get(CitedLinksComponent.tagName)) {
  customElements.define(CitedLinksComponent.tagName, CitedLinksComponent);
}
