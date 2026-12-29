import { alerts } from '../../alerts/alerts-service.ts';
import { SHOW, sourcesText } from '../../alerts/alerts.ts';
import type { AlertsState, Show } from '../../alerts/alerts.ts';
import { templateFor } from '../../alerts/start-from.ts';
import { dayText, dueText, today } from '../../career/submissions.ts';
import { BaseComponent } from '../../core/base-component.ts';
import type { Opportunity } from '../../feeds/feed.ts';
import type { Match } from '../../feeds/match.ts';
import { documentStore } from '../../store/document-store.ts';
import { uiStore } from '../../store/ui-store.ts';
import { startFrom } from '../../templates/template-service.ts';
import { TEMPLATES } from '../../templates/templates.ts';
import { debounce } from '../../util/debounce.ts';
import template from './alerts-panel.html?raw';
import style from './alerts-panel.css?raw';

const KIND = {
  grant: 'Grant',
  fellowship: 'Fellowship',
  scholarship: 'Scholarship',
  prize: 'Prize',
  tender: 'Tender',
  consultation: 'Consultation',
};
/** A deadline this near, in days, stands out. */
const SOON = 14;

/** Funding and tenders that match the open document (#79, ADR 0068). */
export class AlertsPanelComponent extends BaseComponent {
  static tagName = 'alerts-panel';
  shown: AlertsState['matches'] | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    const source = () => documentStore.getState().source;
    const on = this.querySelector<HTMLInputElement>('.alerts-on')!;
    on.addEventListener(
      'change',
      () => void alerts.setOn(on.checked, source())
    );
    const words = this.querySelector<HTMLTextAreaElement>('.alerts-words')!;
    const choose = debounce((id: string | null, text: string) => {
      // Not for a document opened since.
      if (alerts.store.getState().documentId === id)
        alerts.choose({ words: text });
    }, 400);
    words.addEventListener('input', () =>
      choose(alerts.store.getState().documentId, words.value)
    );
    this.querySelector('.alerts-suggest')!.addEventListener('click', () =>
      alerts.suggest(source())
    );
    const show = this.querySelector<HTMLSelectElement>('.alerts-show')!;
    for (const [value, name] of Object.entries(SHOW))
      show.add(new Option(name, value));
    show.addEventListener('change', () =>
      alerts.choose({ show: show.value as Show })
    );
    const country = this.querySelector<HTMLSelectElement>('.alerts-country')!;
    country.addEventListener('change', () =>
      alerts.choose({ country: country.value })
    );
    this.querySelector('.alerts')!.addEventListener('toggle', () =>
      this.seen()
    );
    uiStore.addEventListener('change', () => this.seen());
    alerts.store.addEventListener('change', ((e: CustomEvent<AlertsState>) =>
      this.render(e.detail)) as EventListener);
    this.render(alerts.store.getState());
  }

  /** New ones have been seen once the open list is on the screen. */
  seen() {
    const { explorerOpen, sideView } = uiStore.getState();
    const open = this.querySelector<HTMLDetailsElement>('.alerts')!.open;
    if (explorerOpen && sideView === 'career' && open) alerts.markSeen();
  }

  render(state: AlertsState) {
    this.querySelector<HTMLInputElement>('.alerts-on')!.checked = state.on;
    this.querySelector<HTMLElement>('.alerts-body')!.hidden = !state.on;
    this.querySelector('.alerts-count')!.textContent = state.fresh
      ? ` (${state.fresh} new)`
      : '';
    const words = this.querySelector<HTMLTextAreaElement>('.alerts-words')!;
    // Never while the author is typing in it.
    if (document.activeElement !== words) words.value = state.words;
    this.querySelector<HTMLSelectElement>('.alerts-show')!.value = state.show;
    this.querySelector<HTMLSelectElement>('.alerts-country')!.value =
      state.country;
    this.querySelector('.alerts-status')!.textContent = state.status;
    const now = today(new Date());
    this.querySelector('.alerts-sources')!.textContent = state.sources.length
      ? `From ${sourcesText(state.sources, now)}. Check the official page before you apply.`
      : '';
    // Rebuilt only when it changes, so it keeps the focus and what is open.
    if (this.shown !== state.matches) {
      this.shown = state.matches;
      this.querySelector('.alerts-list')!.replaceChildren(
        ...state.matches.map((m) => this.item(m, state.seen, now))
      );
    }
    if (state.fresh) this.seen();
  }

  item({ item: o, words }: Match<Opportunity>, seen: string, now: string) {
    const li = (
      this.querySelector<HTMLTemplateElement>('.alerts-item-template')!.content
        .firstElementChild as HTMLElement
    ).cloneNode(true) as HTMLElement;
    const set = (selector: string, text: string) => {
      const el = li.querySelector<HTMLElement>(selector)!;
      el.textContent = text;
      el.hidden = !text;
    };
    set('.alerts-new', o.added > seen ? 'New' : '');
    const title = li.querySelector<HTMLAnchorElement>('.alerts-title')!;
    title.textContent = o.title;
    title.href = o.url;
    set(
      '.alerts-due',
      [
        o.forecast ? 'Not open yet' : '',
        o.closes
          ? `closes ${dueText(o.closes, now)} (${dayText(o.closes)})`
          : 'no closing date given',
      ]
        .filter(Boolean)
        .join(', ')
        .replace(/^./, (c) => c.toUpperCase())
    );
    const days = (Date.parse(o.closes) - Date.parse(now)) / 86_400_000;
    li.querySelector('.alerts-due')!.toggleAttribute('data-soon', days <= SOON);
    set(
      '.alerts-meta',
      [KIND[o.kind], o.funder, o.country, o.amount].filter(Boolean).join(' · ')
    );
    set('.alerts-summary', o.summary);
    set(
      '.alerts-who',
      o.eligibility.length ? `Who may apply: ${o.eligibility.join('; ')}.` : ''
    );
    li.querySelector<HTMLElement>('.alerts-more')!.hidden =
      !o.summary && !o.eligibility.length;
    set('.alerts-why', `Matches ${words.join(', ')}`);
    const from = TEMPLATES.find((t) => t.id === templateFor(o));
    set('.alerts-start', from ? `Start: ${from.name}` : '');
    if (from)
      li.querySelector('.alerts-start')!.addEventListener(
        'click',
        () => void startFrom(from)
      );
    const hide = li.querySelector('.alerts-hide')!;
    hide.setAttribute('aria-label', `Hide “${o.title}”`);
    hide.addEventListener('click', () => alerts.hide(o.id));
    return li;
  }
}

if (!customElements.get(AlertsPanelComponent.tagName)) {
  customElements.define(AlertsPanelComponent.tagName, AlertsPanelComponent);
}
