import { BaseComponent } from '../../core/base-component.ts';
import {
  addFromZotero,
  keysLabel,
  paletteStore,
} from '../../palette/palette-service.ts';
import { zoteroLink } from '../../references/zotero.ts';
import type { ZoteroHit } from '../../references/zotero.ts';
import { menuFocusIndex } from '../../util/menu-keys.ts';
import {
  foundInZotero,
  workspaceActions,
} from '../../workspace/workspace-service.ts';
import look from '../command-list/command-list.css?raw';
import template from './zotero-search.html?raw';
import style from './zotero-search.css?raw';

const START = 'Press Enter to search.';

/**
 * Search Zotero from the command list (#229), in the list's own place and
 * look. Enter searches, then adds the chosen result to the .bib file;
 * Ctrl/⌘+Enter opens it in Zotero. Nothing is sent before Enter (ADR 0009).
 */
export class ZoteroSearchComponent extends BaseComponent {
  static tagName = 'zotero-search';
  hits: ZoteroHit[] = [];
  chosen = 0;
  /** The search whose answer is wanted: an earlier one's is dropped. */
  search = 0;

  constructor() {
    super(template, look + style);
  }

  init() {
    const dialog = this.querySelector('dialog')!;
    const query = this.querySelector<HTMLInputElement>('.commands-query')!;
    const list = this.querySelector<HTMLUListElement>('.commands-list')!;
    const open = this.querySelector<HTMLAnchorElement>('.found-open')!;
    this.querySelector('.found-open-keys')!.textContent = keysLabel([
      'Mod+Enter',
    ]);

    paletteStore.addEventListener('change', () => {
      const { zotero } = paletteStore.getState();
      if (zotero && !dialog.open) {
        query.value = '';
        this.show([], START);
        dialog.showModal();
        query.focus();
      } else if (!zotero && dialog.open) dialog.close();
    });
    dialog.addEventListener('close', () => {
      this.search++;
      paletteStore.setState({ zotero: false });
    });
    dialog.addEventListener('pointerdown', (e) => {
      if (e.target === dialog) dialog.close();
    });

    const add = () => {
      const hit = this.hits[this.chosen];
      dialog.close();
      void addFromZotero(hit);
    };
    // Another text is another search: Enter must not add an old result.
    query.addEventListener('input', () => this.show([], START));
    query.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (!this.hits.length) void this.find(query.value);
        else if (!e.ctrlKey && !e.metaKey) add();
        else if (!open.hidden) open.click();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      if (this.hits.length)
        this.choose(menuFocusIndex(this.chosen, this.hits.length, e.key)!);
    });
    // The focus stays in the box.
    list.addEventListener('pointerdown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const li = (e.target as Element).closest<HTMLElement>('.command');
      if (li) this.choose([...list.children].indexOf(li));
    });
    this.querySelector('.found-add')!.addEventListener('click', add);
  }

  async find(query: string) {
    this.show([], 'Searching Zotero…');
    const mine = this.search;
    const r = await workspaceActions.findInZotero(query);
    if (mine !== this.search) return;
    if (r.ok) this.show(r.hits, foundInZotero(r.hits.length));
    else this.show([], r.message);
  }

  show(hits: ZoteroHit[], status: string) {
    this.search++;
    this.hits = hits;
    const item = this.querySelector<HTMLTemplateElement>('.found-template')!;
    this.querySelector('.commands-list')!.replaceChildren(
      ...hits.map((hit, i) => {
        const li = item.content.firstElementChild!.cloneNode(
          true
        ) as HTMLElement;
        li.id = `zotero-found-${i}`;
        li.querySelector('.found-title')!.textContent = hit.title;
        li.querySelector('.found-by')!.textContent = [hit.creators, hit.year]
          .filter(Boolean)
          .join(', ');
        const has = workspaceActions.entryFor(hit);
        li.querySelector('.command-group')!.textContent = has
          ? `In ${has.file}.bib`
          : '';
        return li;
      })
    );
    this.querySelector('.commands-none')!.textContent = status;
    this.querySelector<HTMLElement>('.found-actions')!.hidden = !hits.length;
    this.querySelector('.found-add-text')!.textContent =
      `Add to ${workspaceActions.citedFile()}.bib`;
    this.choose(0);
  }

  choose(index: number) {
    this.chosen = index;
    const items = [...this.querySelectorAll<HTMLElement>('.command')];
    for (const [i, li] of items.entries())
      li.setAttribute('aria-selected', String(i === index));
    const query = this.querySelector('.commands-query')!;
    query.setAttribute('aria-expanded', String(items.length > 0));
    if (items[index]) {
      query.setAttribute('aria-activedescendant', items[index].id);
      items[index].scrollIntoView({ block: 'nearest' });
    } else query.removeAttribute('aria-activedescendant');
    const key = this.hits[index]?.key;
    const open = this.querySelector<HTMLAnchorElement>('.found-open')!;
    open.hidden = !key;
    if (key) open.href = zoteroLink(key);
    else open.removeAttribute('href');
  }
}

if (!customElements.get(ZoteroSearchComponent.tagName)) {
  customElements.define(ZoteroSearchComponent.tagName, ZoteroSearchComponent);
}
