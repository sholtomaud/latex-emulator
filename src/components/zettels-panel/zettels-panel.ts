import { BaseComponent } from '../../core/base-component.ts';
import { zoteroPluginActions } from '../../references/zotero-plugin-service.ts';
import { zoteroLink } from '../../references/zotero.ts';
import { caretStore } from '../../store/editor-bridge.ts';
import { uiStore } from '../../store/ui-store.ts';
import { zoteroPluginStore } from '../../store/zotero-plugin-store.ts';
import { debounce } from '../../util/debounce.ts';
import {
  graphAround,
  layOut,
  matching,
  sectionAt,
  seedsIn,
} from '../../zettels/around.ts';
import { isLost } from '../../zettels/links.ts';
import type { ZettelLink } from '../../zettels/links.ts';
import {
  ZETTEL_TYPE,
  useZettel,
  zettels,
} from '../../zettels/zettels-service.ts';
import type { ZettelNode } from '../../../zotero-plugin/src/protocol.ts';
import '../zettel-drafts/zettel-drafts.ts';
import template from './zettels-panel.html?raw';
import style from './zettels-panel.css?raw';

const SVG = 'http://www.w3.org/2000/svg';
/** The graph's box, in its own units, and how many notes fit in it. */
const BOX = { width: 260, height: 190, margin: 18 };
const GRAPH_SIZE = 24;
const LIST_SIZE = 200;
const INBOX_SIZE = 20;

/** The Zettels view (ADR 0070): the notes, and the paragraphs drawing on them. */
export class ZettelsPanelComponent extends BaseComponent {
  static tagName = 'zettels-panel';
  /** The zettel shown in full, by key. */
  opened: string | null = null;
  /** What the list was last drawn from. */
  drawn: unknown[] = [];

  constructor() {
    super(template, style);
  }

  init() {
    this.on('.zettels-refresh', 'click', () => void this.load());
    this.on('.zettels-connect-open', 'click', () => {
      uiStore.setState({ sideView: 'references' });
      const plugin = document.querySelector<HTMLDetailsElement>(
        '.zotero-plugin-details'
      );
      if (plugin) plugin.open = true;
      plugin?.scrollIntoView({ block: 'nearest' });
    });
    this.on('.zettels-query', 'input', () => this.list());
    const soon = debounce(() => this.show(), 100);
    zettels.store.addEventListener('change', soon);
    caretStore.addEventListener('change', soon);
    uiStore.addEventListener('change', soon);
    zoteroPluginStore.addEventListener('change', soon);
    this.show();
  }

  on(selector: string, event: string, run: () => void) {
    this.querySelector(selector)!.addEventListener(event, run);
  }

  clone<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.querySelector<HTMLTemplateElement>(
      `.${name}-template`
    )!.content.firstElementChild!.cloneNode(true) as T;
  }

  say(text: string) {
    this.querySelector('.zettels-status')!.textContent = text;
  }

  async load() {
    // Reading a remembered connection may ask: the view was just opened.
    await zoteroPluginActions.check();
    if (zoteroPluginStore.getState().status.state === 'connected')
      await zettels.load();
  }

  asked = false;

  show() {
    const { explorerOpen, sideView } = uiStore.getState();
    if (!explorerOpen || sideView !== 'zettels') return;
    const connection = zoteroPluginStore.getState().status.state;
    const { status, message, zettels: all } = zettels.store.getState();
    if (!this.asked || (status === 'idle' && connection === 'connected')) {
      this.asked = true;
      void this.load();
    }
    const set = (selector: string, hidden: boolean) =>
      (this.querySelector<HTMLElement>(selector)!.hidden = hidden);
    set('.zettels-connect', connection === 'connected');
    set('.zettels-all', status !== 'ready' && !all.length && !this.links());
    this.say(
      message ||
        (status === 'loading' && !all.length
          ? 'Reading your zettels…'
          : status === 'ready' && !all.length
            ? 'No zettels yet. In Zotero, write a note whose first line is an ID and a claim, such as “1 Energy is the currency of systems”, and put it in the Zettelkasten collection.'
            : '')
    );
    this.here();
    this.graph();
    this.inbox();
    this.list();
  }

  links = () => zettels.store.getState().links.length;

  open(key: string) {
    this.opened = key;
    const query = this.querySelector<HTMLInputElement>('.zettels-query')!;
    const z = zettels.store.getState().zettels.find((x) => x.key === key);
    // It must be in the list to be shown there.
    if (z) query.value = z.id;
    this.list();
    const item = this.querySelector('.zettel-detail')?.closest('li');
    item?.scrollIntoView({ block: 'nearest' });
    item?.querySelector<HTMLElement>('.zettel-open')!.focus();
  }

  /** The caret's paragraph. */
  here() {
    const { offset } = caretStore.getState();
    const linked = zettels.linksHere(offset);
    const empty = this.querySelector<HTMLElement>('.here-empty')!;
    empty.hidden = !!linked.length;
    empty.textContent =
      'No zettels linked. Open one below, then Link to this paragraph.';
    this.querySelector('.here-list')!.replaceChildren(
      ...linked.map((l) => this.paragraphLink(l))
    );
    const lost = zettels.store.getState().links.filter(isLost);
    const box = this.querySelector<HTMLElement>('.lost')!;
    box.hidden = !lost.length;
    box.querySelector('summary')!.textContent =
      `Links to deleted paragraphs (${lost.length})`;
    box
      .querySelector('ul')!
      .replaceChildren(...lost.map((l) => this.paragraphLink(l)));
  }

  paragraphLink(l: ZettelLink) {
    const now = zettels.store.getState().zettels.find((z) => z.key === l.key);
    const { id, title } = now ?? l;
    return this.link(
      `${id} ${title}`,
      now ? () => this.open(l.key) : null,
      `Unlink ${id} from this paragraph`,
      () => zettels.unlinkParagraph(l)
    );
  }

  link(
    text: string,
    open: (() => void) | null,
    removeLabel: string,
    remove: () => void
  ) {
    const li = this.clone('link');
    const button = li.querySelector<HTMLButtonElement>('.link-open')!;
    button.textContent = text;
    button.disabled = !open;
    if (open) button.addEventListener('click', open);
    const x = li.querySelector('.link-remove')!;
    x.setAttribute('aria-label', removeLabel);
    x.setAttribute('title', removeLabel);
    x.addEventListener('click', remove);
    return li;
  }

  graph() {
    const { zettels: all, links, source } = zettels.store.getState();
    const section = sectionAt(source, caretStore.getState().offset);
    this.querySelector('.graph-title')!.textContent =
      `Around “${section.title}”`;
    const graph = graphAround(
      all,
      seedsIn(all, links, source, section.range),
      GRAPH_SIZE
    );
    this.querySelector<HTMLElement>('.graph-empty')!.hidden =
      !!graph.nodes.length;
    const more = this.querySelector<HTMLElement>('.graph-more')!;
    more.hidden = !graph.more;
    more.textContent = `${graph.more} more aren’t drawn.`;
    const host = this.querySelector('.graph')!;
    if (!graph.nodes.length) return host.replaceChildren();

    const el = (name: string, attributes: Record<string, unknown>) => {
      const e = document.createElementNS(SVG, name);
      for (const [k, v] of Object.entries(attributes))
        e.setAttribute(k, String(v));
      return e;
    };
    const { width, height, margin } = BOX;
    const at = layOut(graph, width, height, margin);
    const place = new Map(graph.nodes.map((n, i) => [n.id, at[i]]));
    const svg = el('svg', {
      viewBox: `0 0 ${width} ${height}`,
      role: 'group',
      'aria-label': 'Graph of zettels',
    });
    for (const e of graph.edges) {
      const a = place.get(e.from)!;
      const b = place.get(e.to)!;
      svg.append(
        el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: e.kind })
      );
    }
    graph.nodes.forEach((n, i) => {
      const label = `${n.id} ${n.title}`;
      const g = el('g', {
        class: n.near ? 'node near' : 'node',
        role: 'button',
        tabindex: 0,
        'aria-label': label,
        transform: `translate(${at[i].x} ${at[i].y})`,
      });
      const title = el('title', {});
      title.textContent = label;
      const text = el('text', { y: -8 });
      text.textContent = n.id;
      g.append(title, el('circle', { r: n.near ? 4 : 6 }), text);
      const key = all.find((z) => z.id === n.id)!.key;
      g.addEventListener('click', () => this.open(key));
      g.addEventListener('keydown', (e) => {
        if (!['Enter', ' '].includes((e as KeyboardEvent).key)) return;
        e.preventDefault();
        this.open(key);
      });
      svg.append(g);
    });
    host.replaceChildren(svg);
  }

  inbox() {
    const waiting = zettels.inbox();
    const box = this.querySelector<HTMLElement>('.zettels-inbox')!;
    box.hidden = !waiting.length;
    box.querySelector('summary')!.textContent = `Inbox (${waiting.length})`;
    const more = box.querySelector<HTMLElement>('.inbox-more')!;
    more.hidden = waiting.length <= INBOX_SIZE;
    more.textContent = `The first ${INBOX_SIZE} are shown.`;
    box.querySelector('ul')!.replaceChildren(
      ...waiting.slice(0, INBOX_SIZE).map((z) => {
        const li = this.clone('inbox');
        li.querySelector('.inbox-name')!.textContent = `${z.id} ${z.title}`;
        li.querySelector('.detail-body')!.textContent = z.body;
        li.querySelector('.inbox-sources')!.textContent = z.sources
          .map((s) => s.title)
          .join('; ');
        const button = (name: string, run: () => Promise<void>) => {
          const b = li.querySelector<HTMLButtonElement>(`.inbox-${name}`)!;
          b.setAttribute('aria-label', `${b.textContent!.trim()} ${z.id}`);
          b.addEventListener('click', () => {
            for (const x of li.querySelectorAll('button')) x.disabled = true;
            void run();
          });
        };
        button('accept', () => zettels.accept(z));
        button('reject', () => zettels.reject(z));
        return li;
      })
    );
  }

  /** Drawn again only when it would differ, so nothing being typed is lost. */
  list() {
    const { zettels: all } = zettels.store.getState();
    const query = this.querySelector<HTMLInputElement>('.zettels-query')!.value;
    const now = [all, query, this.opened];
    if (now.every((x, i) => x === this.drawn[i])) return;
    if (all !== this.drawn[0])
      this.querySelector('#zettels-ids')!.replaceChildren(
        ...all.map((z) => new Option(z.title, z.id))
      );
    this.drawn = now;
    const found = matching(all, query);
    this.querySelector('.all-title')!.textContent = query
      ? `Found (${found.length})`
      : `All zettels (${all.length})`;
    this.querySelector('.zettel-list')!.replaceChildren(
      ...found.slice(0, LIST_SIZE).map((z) => this.zettel(z))
    );
    const more = this.querySelector<HTMLElement>('.list-more')!;
    more.hidden = found.length <= LIST_SIZE;
    more.textContent = `The first ${LIST_SIZE} are shown. Search to see others.`;
  }

  zettel(z: ZettelNode) {
    const li = this.clone('zettel');
    li.title = 'Drag it into the text to use it';
    li.querySelector('.zettel-id')!.textContent = z.id;
    li.querySelector('.zettel-name')!.textContent = z.title;
    li.addEventListener('dragstart', (e) => {
      e.dataTransfer!.setData(ZETTEL_TYPE, z.key);
      e.dataTransfer!.setData('text/plain', `${z.title}\n\n${z.body}`.trim());
      e.dataTransfer!.effectAllowed = 'copy';
    });
    const open = li.querySelector('.zettel-open')!;
    const shown = this.opened === z.key;
    open.setAttribute('aria-expanded', String(shown));
    open.addEventListener('click', () => {
      this.opened = shown ? null : z.key;
      this.list();
      this.querySelectorAll<HTMLElement>('.zettel-open')
        .values()
        .find((b) => b.querySelector('.zettel-id')!.textContent === z.id)
        ?.focus();
    });
    if (shown) li.append(this.detail(z));
    return li;
  }

  detail(z: ZettelNode) {
    const all = zettels.store.getState().zettels;
    const el = this.clone('detail');
    el.querySelector('.detail-body')!.textContent = z.body;
    el.querySelector('.detail-tags')!.textContent = z.tags.join(', ');
    el.querySelector('.detail-sources')!.append(
      ...z.sources.map((s) => {
        const li = document.createElement('li');
        li.textContent = `${s.title} (${s.citationKey})`;
        return li;
      })
    );
    el.querySelector('.detail-links')!.append(
      ...z.links.flatMap((id) => {
        const other = all.find((x) => x.id === id);
        return other
          ? this.link(
              `${id} ${other.title}`,
              () => this.open(other.key),
              `Unlink ${z.id} and ${id}`,
              () => void zettels.relate(z.id, id, false)
            )
          : [];
      })
    );
    el.querySelector('.detail-use')!.addEventListener(
      'click',
      () =>
        void useZettel(z, caretStore.getState().offset).then((problem) =>
          this.say(problem)
        )
    );
    el.querySelector('.detail-link')!.addEventListener('click', () => {
      if (zettels.linkParagraph(z, caretStore.getState().offset)) this.say('');
      else
        this.say(
          'Put the caret in a paragraph of the text first, then link it.'
        );
    });
    el.querySelector('a')!.href = zoteroLink(z.key);
    const form = el.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = form.querySelector('input')!.value.trim();
      if (!all.some((x) => x.id === id)) this.say(`There is no zettel ${id}.`);
      else if (id === z.id) this.say('A zettel can’t link to itself.');
      else void zettels.relate(z.id, id, true);
    });
    return el;
  }
}

if (!customElements.get(ZettelsPanelComponent.tagName)) {
  customElements.define(ZettelsPanelComponent.tagName, ZettelsPanelComponent);
}
