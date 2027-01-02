import { BaseComponent } from '../../core/base-component.ts';
import { changes } from '../../changes/changes-service.ts';
import { groupChanges } from '../../changes/changes.ts';
import { stackCards } from '../../changes/margin.ts';
import { comments } from '../../comments/comments-service.ts';
import { authorLabel } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';
import { isShown } from '../../comments/margin-view.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { pageMarks } from '../../store/page-marks.ts';
import { uiStore } from '../../store/ui-store.ts';
import {
  REVIEW_DOCKS,
  parseReviewDock,
  reviewPlace,
} from '../../comments/review-place.ts';
import type { ReviewPlace } from '../../comments/review-place.ts';
import { layoutPanes } from '../../util/pane-layout.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { showChangeCards } from '../change-card/change-card.ts';
import '../thread-actions/thread-actions.ts';
import type { ThreadActionsComponent } from '../thread-actions/thread-actions.ts';
import template from './review-margin.html?raw';
import style from './review-margin.css?raw';

const GAP_PX = 6;

/** Ctrl/⌘+Enter sends a comment or a reply. */
const isSend = (e: KeyboardEvent) =>
  e.key === 'Enter' && (e.ctrlKey || e.metaKey);

/** What the cards are level with: the editor, or the rendered page. */
export interface MarginText {
  /** A source offset's distance from the top of the text, in pixels. */
  topOf(offset: number): number;
  contentHeight(): number;
  scrollTop(): number;
  setScrollTop(top: number): void;
}

/** The texts to be level with, and their panes, once they are there. */
type Side = 'editor' | 'page';
const texts: Partial<Record<Side, { text: MarginText; pane: HTMLElement }>> =
  {};
const paneSizes: Partial<Record<Side, ResizeObserver>> = {};
const margins = new Set<ReviewMarginComponent>();
const updateAll = () => margins.forEach((m) => m.update());

/** Where the cards go now (ADR 0094); null when they have no place. */
export function placeNow(): ReviewPlace | null {
  const ui = uiStore.getState();
  return reviewPlace({
    ...ui,
    marks: pageMarks.getState().on,
    edge: !!layoutPanes(ui, window.innerWidth)?.reviewAtEdge,
    editorWidth: texts.editor?.pane.clientWidth ?? 0,
    pageWidth: texts.page?.pane.clientWidth ?? 0,
  });
}

/** At the edge, the cards are level with the LaTeX while that is open. */
const levelWith = (place: ReviewPlace | null): Side | null =>
  place === 'window'
    ? uiStore.getState().view === 'preview'
      ? 'page'
      : 'editor'
    : place;

/** The cards level with a text, wherever they are: it scrolled or moved. */
export const cardsOf = (side: Side) => {
  const level = () => [...margins].filter((m) => levelWith(m.place) === side);
  return {
    scrolledTo: (top: number) => level().forEach((m) => m.scrolledTo(top)),
    relayout: () => level().forEach((m) => m.relayout()),
  };
};

/** Give the cards a text to be level with, and the pane they share with it. */
export function attachText(side: Side, text: MarginText, pane: HTMLElement) {
  texts[side] = { text, pane };
  // Deferred a frame: showing the margin resizes the text beside it.
  // The page's pane can be in a window of its own (#306).
  const view = pane.ownerDocument.defaultView!;
  paneSizes[side]?.disconnect();
  paneSizes[side] = new view.ResizeObserver(() =>
    view.requestAnimationFrame(updateAll)
  );
  paneSizes[side].observe(pane);
  updateAll();
}

/**
 * Open comments and tracked changes as cards level with their text, and
 * scrolling with it (ADR 0035). There is one of these beside the editor,
 * one beside the page and one at the window's edge; the one where the
 * comments go (ADR 0094) shows. Left to themselves, they show when there is
 * something to show and room for it; pinned, always, until they are hidden.
 */
export class ReviewMarginComponent extends BaseComponent {
  static tagName = 'review-margin';
  place: ReviewPlace = 'editor';
  scroller!: HTMLElement;
  list!: HTMLElement;
  draft!: HTMLFormElement;
  frame = 0;

  constructor() {
    super(template, style);
  }

  init() {
    this.scroller = this.querySelector<HTMLElement>('.margin-scroll')!;
    this.list = this.querySelector<HTMLElement>('.margin-cards')!;
    this.draft = this.querySelector<HTMLFormElement>('.margin-draft')!;
    const on = (selector: string, act: () => void) =>
      this.querySelector(selector)!.addEventListener('click', act);
    on('.accept-all', () => void changes.acceptAll());
    on('.reject-all', () => changes.rejectAll());
    on('.margin-hide', () => uiStore.setState({ reviewMargin: false }));
    on('.draft-cancel', () => comments.cancelDraft());

    const input = this.draft.querySelector('textarea')!;
    const submit = () => {
      if (!input.value.trim()) return;
      void comments.addDraft(input.value);
      input.value = '';
    };
    this.draft.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    input.addEventListener('keydown', (e) => {
      if (isSend(e)) {
        e.preventDefault();
        submit();
      }
      if (e.key === 'Escape') comments.cancelDraft();
    });
    // Scrolling over the margin scrolls the text with it.
    this.scroller.addEventListener('scroll', () =>
      this.text?.setScrollTop(this.scroller.scrollTop)
    );
    this.listPlaces();
    // A card that grows (a reply box dragged taller) moves those below.
    this.sizes.observe(this.draft);

    this.place = (this.dataset.place ?? 'editor') as ReviewPlace;
    this.classList.toggle('at-edge', this.place === 'window');
    margins.add(this);
    const update = () => this.update();
    for (const store of [
      comments.store,
      changes.store,
      threadWork.store,
      uiStore,
      pageMarks,
    ])
      store.addEventListener('change', update);
    window.addEventListener('resize', update);
    update();
  }

  get text(): MarginText | null {
    return texts[levelWith(this.place)!]?.text ?? null;
  }

  /** The places to choose from, over the pin. */
  listPlaces() {
    const select = this.querySelector('select')!;
    for (const { dock, label } of REVIEW_DOCKS)
      select.append(new Option(label, dock));
    select.addEventListener('change', () => {
      uiStore.setState({ reviewDock: parseReviewDock(select.value) });
      // This one may be gone: the keyboard goes on where the cards went.
      const now = [...margins].find((m) => !m.hidden);
      now?.querySelector('select')!.focus({ preventScroll: true });
    });
  }

  sizes = new ResizeObserver(() => this.relayout());

  /** Moved with the page to its own window or back (#306). */
  connectedCallback() {
    super.connectedCallback();
    const view = this.ownerDocument.defaultView!;
    this.sizes.disconnect();
    this.sizes = new view.ResizeObserver(() => this.relayout());
    for (const card of this.list.children) this.sizes.observe(card);
  }

  update() {
    const c = comments.store.getState();
    const s = changes.store.getState();
    const threads = c.threads.filter(isShown);
    const groups = groupChanges(s.changes);
    const place = placeNow();
    const level = levelWith(place) === 'page';
    if (level !== pageMarks.getState().level) pageMarks.setState({ level });
    const { reviewDock } = uiStore.getState();
    const any = threads.length > 0 || groups.length > 0 || !!c.draft;
    const show = place === this.place && (any || reviewDock !== 'auto');
    this.hidden = !show;
    if (!show) return;

    this.querySelector<HTMLElement>('.margin-empty')!.hidden = any;
    this.querySelector('select')!.value = reviewDock;
    this.querySelector('.margin-place')!.classList.toggle(
      'pinned',
      reviewDock !== 'auto'
    );
    for (const b of this.querySelectorAll<HTMLElement>(
      '.accept-all, .reject-all'
    ))
      b.hidden = !groups.length;

    const cards = showChangeCards(this.list, groups, s);
    cards.forEach((card, i) => {
      card.dataset.at = String(groups[i].changes[0].start);
      this.sizes.observe(card);
    });
    this.showThreads(threads, s.focus ? null : c.focus);

    const opening = this.draft.hidden && !!c.draft;
    this.draft.hidden = !c.draft;
    if (c.draft) this.draft.dataset.at = String(c.draft.start);
    this.placeCards();
    if (opening)
      this.draft.querySelector('textarea')!.focus({ preventScroll: true });
  }

  showThreads(threads: Thread[], focus: string | null) {
    const old = new Map(
      [...this.list.querySelectorAll<HTMLElement>('.margin-thread')].map(
        (el) => [el.dataset.thread, el]
      )
    );
    for (const t of threads) {
      const card = old.get(t.id) ?? this.threadCard(t);
      old.delete(t.id);
      card.dataset.at = String(t.anchor.start);
      card.classList.toggle('focused', t.id === focus);
      const messages = card.querySelector('.margin-messages')!;
      // Messages are only ever added.
      for (const m of t.messages.slice(messages.childElementCount)) {
        const item = this.clone('.message-template');
        item.querySelector('.message-author')!.textContent = authorLabel(m);
        item.querySelector('.message-text')!.textContent = m.text;
        messages.append(item);
      }
      card.querySelector<ThreadActionsComponent>('thread-actions')!.show(t);
    }
    for (const gone of old.values()) gone.remove();
  }

  threadCard(t: Thread): HTMLElement {
    const card = this.clone('.thread-template');
    card.dataset.thread = t.id;
    const quote = t.anchor.quote.replace(/\s+/g, ' ').trim();
    card.setAttribute('aria-label', `Comment on “${quote.slice(0, 80)}”`);
    const form = card.querySelector('form')!;
    const input = card.querySelector('textarea')!;
    const send = () => {
      if (!input.value.trim()) return;
      threadWork.reply(t.id, input.value);
      input.value = '';
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      send();
    });
    input.addEventListener('keydown', (e) => {
      if (!isSend(e)) return;
      e.preventDefault();
      send();
    });
    card
      .querySelector('.thread-resolve')!
      .addEventListener(
        'click',
        () => void comments.resolve(t.id, true, 'you')
      );
    const now = () =>
      comments.store.getState().threads.find((x) => x.id === t.id);
    card.querySelector('.margin-messages')!.addEventListener('click', () => {
      const thread = now();
      if (!thread) return;
      requestReveal(thread.anchor);
      comments.focus(t.id);
    });
    input.addEventListener('focus', () => {
      changes.focus(null);
      comments.focus(t.id);
    });
    this.list.append(card);
    this.sizes.observe(card);
    return card;
  }

  clone(selector: string): HTMLElement {
    return this.querySelector<HTMLTemplateElement>(
      selector
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }

  /** Line positions or card heights changed: place the cards again. */
  relayout() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.placeCards());
  }

  placeCards() {
    const { text } = this;
    if (!text || this.hidden) return;
    const cards = [...this.list.children]
      .filter((el): el is HTMLElement => !(el as HTMLElement).hidden)
      .sort((a, b) => Number(a.dataset.at) - Number(b.dataset.at));
    const sizes = cards.map((el) => ({
      top: text.topOf(Number(el.dataset.at)),
      height: el.offsetHeight,
    }));
    const inUse = cards.findIndex((el) =>
      this.draft.hidden ? el.classList.contains('focused') : el === this.draft
    );
    const tops = stackCards(sizes, inUse < 0 ? null : inUse, GAP_PX);
    cards.forEach((el, i) => (el.style.top = `${tops[i]}px`));
    const bottom = cards.length ? tops.at(-1)! + sizes.at(-1)!.height : 0;
    this.list.style.height = `${Math.max(
      text.contentHeight(),
      bottom + GAP_PX
    )}px`;
    this.scrolledTo(text.scrollTop());
  }

  /** The text scrolled: follow, unless reading cards below its end. */
  scrolledTo(top: number) {
    const { text, scroller } = this;
    if (!text || this.hidden) return;
    const max = Math.max(0, text.contentHeight() - this.clientHeight);
    if (top >= max - 1 && scroller.scrollTop > top) return;
    if (scroller.scrollTop !== top) scroller.scrollTop = top;
  }
}

if (!customElements.get(ReviewMarginComponent.tagName)) {
  customElements.define(ReviewMarginComponent.tagName, ReviewMarginComponent);
}
