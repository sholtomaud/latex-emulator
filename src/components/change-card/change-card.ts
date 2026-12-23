import { BaseComponent } from '../../core/base-component.ts';
import { changes } from '../../changes/changes-service.ts';
import type { ChangesState } from '../../changes/changes-controller.ts';
import { describeChanges } from '../../changes/changes.ts';
import type { ChangeDescription, ChangeGroup } from '../../changes/changes.ts';
import { authorLabel } from '../../comments/threads.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import template from './change-card.html?raw';
import style from './change-card.css?raw';

const short = (s: string) => {
  const one = s.replace(/\n/g, '⏎');
  return `“${one.length > 160 ? `${one.slice(0, 159)}…` : one}”`;
};

/**
 * One tracked change, or the changes of one suggestion, with Accept and
 * Reject (ADR 0033). Used in the margin and the Comments view. Text only.
 */
export class ChangeCardComponent extends BaseComponent {
  static tagName = 'change-card';
  group: ChangeGroup | null = null;

  constructor() {
    super(template, style);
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
  }

  /** Needs to be in the page (its template is rendered then). */
  show(group: ChangeGroup, source: string, focused: boolean) {
    this.group = group;
    this.classList.toggle('assistant', group.author === 'assistant');
    this.classList.toggle('focused', focused);
    this.querySelector('.change-author')!.textContent = authorLabel(group);
    this.querySelector('.change-list')!.replaceChildren(
      ...describeChanges(group, source).map((d) => this.line(d))
    );
    const note = this.querySelector<HTMLElement>('.change-note')!;
    note.textContent = group.note ?? '';
    note.hidden = !group.note;
  }

  line({ kind, old, text }: ChangeDescription): HTMLElement {
    const line = document.createElement('span');
    line.className = 'change-line';
    const was = document.createElement('span');
    was.className = 'change-old';
    was.textContent = short(old);
    if (kind === 'inserted') line.append(`Inserted ${short(text)}`);
    else if (kind === 'deleted') line.append('Deleted ', was);
    else line.append('Replaced ', was, ` with ${short(text)}`);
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
