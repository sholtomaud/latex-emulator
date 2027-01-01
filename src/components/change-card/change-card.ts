import { BaseComponent } from '../../core/base-component.ts';
import { changes } from '../../changes/changes-service.ts';
import type { ChangesState } from '../../changes/changes-controller.ts';
import { describeChanges } from '../../changes/changes.ts';
import type { ChangeDescription, ChangeGroup } from '../../changes/changes.ts';
import { replyToChange, talks } from '../../changes/change-talks-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { authorLabel } from '../../comments/threads.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import '../thread-actions/thread-actions.ts';
import type { ThreadActionsComponent } from '../thread-actions/thread-actions.ts';
import template from './change-card.html?raw';
import style from './change-card.css?raw';

/** The most of each text a card shows, until it is asked for all (#264). */
const SHORT = 160;

const short = (s: string) => {
  const one = s.replace(/\n/g, '⏎');
  return `“${one.length > SHORT ? `${one.slice(0, SHORT - 1)}…` : one}”`;
};

/** Changes shown whole, in every view. */
const whole = new Set<string>();

/** Replies being written, by change: a view may make its cards anew. */
const drafts = new Map<string, string>();

/**
 * One tracked change, or the changes of one suggestion, with Accept and
 * Reject (ADR 0035), and a reply box on the assistant's (ADR 0092). Used in
 * the margin and the Comments view. Text only.
 */
export class ChangeCardComponent extends BaseComponent {
  static tagName = 'change-card';
  group: ChangeGroup | null = null;

  constructor() {
    super(template, style);
  }

  talkChanged = () => this.showTalk();

  connectedCallback() {
    super.connectedCallback();
    comments.store.addEventListener('change', this.talkChanged);
    threadWork.store.addEventListener('change', this.talkChanged);
  }

  disconnectedCallback() {
    comments.store.removeEventListener('change', this.talkChanged);
    threadWork.store.removeEventListener('change', this.talkChanged);
  }

  init() {
    const id = () => this.group?.id ?? '';
    this.querySelector('.accept')!.addEventListener(
      'click',
      () => void changes.accept(id())
    );
    this.querySelector('.reject')!.addEventListener('click', () =>
      changes.reject(id())
    );
    this.querySelector('.change-text')!.addEventListener('click', () => {
      const [first] = this.group?.changes ?? [];
      if (!first) return;
      requestReveal(first);
      changes.focus(id());
    });
    this.querySelector('.change-more')!.addEventListener('click', () => {
      if (!whole.delete(id())) whole.add(id());
      const { source, focus } = changes.store.getState();
      for (const card of document.querySelectorAll<ChangeCardComponent>(
        'change-card'
      ))
        if (card.group?.id === id())
          card.show(card.group, source, focus === id());
    });
    const input = this.querySelector('textarea')!;
    const send = () => {
      const text = input.value;
      if (!text.trim()) return;
      input.value = '';
      drafts.delete(id());
      void replyToChange(id(), text);
    };
    this.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      send();
    });
    input.addEventListener('input', () => drafts.set(id(), input.value));
    input.addEventListener('focus', () => changes.focus(id()));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      send();
    });
  }

  /** Needs to be in the page (its template is rendered then). */
  show(group: ChangeGroup, source: string, focused: boolean) {
    this.group = group;
    this.classList.toggle('assistant', group.author === 'assistant');
    this.classList.toggle('focused', focused);
    this.querySelector('.change-author')!.textContent = authorLabel(group);
    const made = describeChanges(group, source);
    const long = made.some(
      (d) => Math.max(d.old.length, d.text.length) > SHORT
    );
    const all = long && whole.has(group.id);
    const more = this.querySelector<HTMLElement>('.change-more')!;
    more.hidden = !long;
    more.textContent = all ? 'Show less' : 'Show all';
    more.setAttribute('aria-expanded', String(all));
    this.querySelector('.change-list')!.replaceChildren(
      ...made.map((d) => this.line(d, all ? (s) => `“${s}”` : short))
    );
    const note = this.querySelector<HTMLElement>('.change-note')!;
    note.textContent = group.note ?? '';
    note.hidden = !group.note;
    const input = this.querySelector('textarea')!;
    const draft = drafts.get(group.id) ?? '';
    if (input.value !== draft) input.value = draft;
    this.showTalk();
  }

  /** What was said about it. The first message is what the card shows. */
  showTalk() {
    const { group } = this;
    if (!group) return;
    const mine = group.author === 'assistant';
    this.querySelector('textarea')!.hidden = !mine;
    this.querySelector<HTMLElement>('.reply')!.hidden = !mine;
    const thread = mine ? talks.of(group.id) : null;
    const said = thread?.messages.slice(1) ?? [];
    const list = this.querySelector<HTMLElement>('.change-messages')!;
    list.hidden = !said.length;
    // Messages are only ever added.
    for (const m of said.slice(list.childElementCount)) {
      const item = document.createElement('li');
      item.className = 'change-message';
      const who = document.createElement('span');
      who.className = 'change-author';
      who.textContent = authorLabel(m);
      item.append(who, ` ${m.text}`);
      list.append(item);
    }
    const actions =
      this.querySelector<ThreadActionsComponent>('thread-actions')!;
    if (thread) actions.show(thread);
    else actions.hidden = true;
  }

  line(
    { kind, old, text }: ChangeDescription,
    quoted: (s: string) => string
  ): HTMLElement {
    const line = document.createElement('span');
    line.className = 'change-line';
    const was = document.createElement('span');
    was.className = 'change-old';
    was.textContent = quoted(old);
    if (kind === 'inserted') line.append(`Inserted ${quoted(text)}`);
    else if (kind === 'deleted') line.append('Deleted ', was);
    else line.append('Replaced ', was, ` with ${quoted(text)}`);
    return line;
  }
}

if (!customElements.get(ChangeCardComponent.tagName)) {
  customElements.define(ChangeCardComponent.tagName, ChangeCardComponent);
}

/** Show `groups` as the cards in `list`, keeping the elements there. */
export function showChangeCards(
  list: Element,
  groups: ChangeGroup[],
  { source, focus }: ChangesState
): ChangeCardComponent[] {
  const old = new Map(
    [...list.querySelectorAll<ChangeCardComponent>('change-card')].map((c) => [
      c.group?.id,
      c,
    ])
  );
  const cards = groups.map((g) => {
    const card =
      old.get(g.id) ??
      (document.createElement('change-card') as ChangeCardComponent);
    old.delete(g.id);
    if (!card.isConnected) list.append(card);
    card.show(g, source, g.id === focus);
    return card;
  });
  for (const gone of old.values()) gone.remove();
  // In document order, for the Tab key; moved only when out of place.
  cards.forEach((card, i) => {
    const next = cards[i + 1];
    if (
      next &&
      !(card.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
      card.after(next);
  });
  return cards;
}
