import { BaseComponent } from '../../core/base-component.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { changes } from '../../changes/changes-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { authorLabel } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';
import { advised } from '../../check-in/check-in-controller.ts';
import { checkIns, sinceStore } from '../../check-in/check-in-service.ts';
import { checkInLine } from '../../check-in/check-in-line.ts';
import { needsAnswer, step } from '../../focus/focus.ts';
import type { FocusItem } from '../../focus/focus.ts';
import { focusStore } from '../../focus/focus-service.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import '../thread-actions/thread-actions.ts';
import type { ThreadActionsComponent } from '../thread-actions/thread-actions.ts';
import template from './focus-list.html?raw';
import style from './focus-list.css?raw';

const FOLDED = 'focus-folded';

/**
 * The top three things to focus on, over the chat (ADR 0095), and what
 * needs the author's answer, one at a time: it can be answered here, and
 * the next one comes up. Nothing is stored but whether it is folded.
 */
export class FocusListComponent extends BaseComponent {
  static tagName = 'focus-list';
  /** The one being answered, and its place in the list; null: the top 3. */
  at: { key: string; index: number } | null = null;
  /** Answers being written, by comment. */
  drafts = new Map<string, string>();
  /** One was just answered here: the next one is for the keyboard. */
  answered = false;

  constructor() {
    super(template, style);
  }

  init() {
    const on = (selector: string, act: () => void) =>
      this.querySelector(selector)!.addEventListener('click', act);
    on('.focus-fold', () => {
      writePref(FOLDED, this.folded() ? '' : 'yes');
      this.show();
    });
    on('.focus-answer', () => {
      writePref(FOLDED, '');
      const [first] = this.waiting();
      if (first) this.open(first);
      this.querySelector<HTMLElement>('.focus-next')!.focus();
    });
    on('.focus-prev', () => this.move(-1));
    on('.focus-next', () => this.move(1));
    on('.focus-back', () => {
      this.at = null;
      this.show();
      this.querySelector<HTMLElement>('.focus-answer')!.focus();
    });
    on('.focus-ask', () => void checkIns.askNow());
    on('.focus-said', () => this.reveal(this.current()));
    const input = this.querySelector('textarea')!;
    const send = () => {
      const thread = this.current()?.thread;
      if (!thread || !input.value.trim()) return;
      const text = input.value;
      input.value = '';
      this.drafts.delete(thread);
      this.answered = true;
      threadWork.reply(thread, text);
    };
    on('thread-actions', () => (this.answered = true));
    this.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      send();
    });
    input.addEventListener('input', () => {
      const thread = this.current()?.thread;
      if (thread) this.drafts.set(thread, input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      send();
    });
    const show = () => this.show();
    focusStore.addEventListener('change', show);
    threadWork.store.addEventListener('change', show);
    checkIns.store.addEventListener('change', show);
    sinceStore.addEventListener('change', show);
    show();
  }

  folded = () => !!readPref(FOLDED);
  waiting = () => needsAnswer(focusStore.getState().items);
  current = (): FocusItem | null =>
    this.waiting().find((i) => i.key === this.at?.key) ?? null;

  move(by: 1 | -1) {
    this.answered = false;
    const item = step(
      this.waiting(),
      this.at?.key ?? null,
      by,
      this.at?.index ?? 0
    );
    if (item) this.open(item);
  }

  /** Show one to answer, and its text in the editor. */
  open(item: FocusItem) {
    const index = this.waiting().findIndex((i) => i.key === item.key);
    this.at = { key: item.key, index };
    this.reveal(item);
    this.show();
  }

  reveal(item: FocusItem | null) {
    if (!item) return;
    // The keyboard stays here to answer one or go on.
    if (item.range) requestReveal(item.range, !!this.at);
    if (item.groups) changes.focus(item.groups[0]);
    else if (item.thread) {
      changes.focus(null);
      comments.focus(item.thread);
    }
  }

  show() {
    const { items } = focusStore.getState();
    const waiting = this.waiting();
    const { since } = sinceStore.getState();
    const check = checkIns.store.getState();
    this.hidden = !items.length && !since;
    const $ = <T extends HTMLElement>(s: string) => this.querySelector<T>(s)!;
    const folded = this.folded();
    $('.focus-fold').setAttribute('aria-expanded', String(!folded));
    $('.focus-body').hidden = folded;

    if (this.at) {
      const { key, index } = this.at;
      const now = waiting.findIndex((i) => i.key === key);
      if (now >= 0) this.at.index = now;
      else {
        // Settled, here or elsewhere: on to the one in its place.
        const next = step(waiting, key, 1, index);
        const { answered } = this;
        this.answered = false;
        if (next && answered) {
          this.open(next);
          return this.querySelector('textarea')!.focus();
        }
        // Settled elsewhere: the author is at work there.
        if (next)
          this.at = {
            key: next.key,
            index: waiting.findIndex((i) => i.key === next.key),
          };
        else {
          this.at = null;
          if (answered) $('.focus-fold').focus();
        }
      }
    }
    const answer = $('.focus-answer');
    answer.textContent = `${waiting.length} ${waiting.length === 1 ? 'needs' : 'need'} your answer`;
    answer.hidden = !waiting.length || (!!this.at && !folded);
    $('.focus-top').hidden = !!this.at;
    $('.focus-since').textContent = since;
    $('.focus-since').hidden = !since || !!this.at;
    $('.focus-check').hidden = !check.on || !!this.at;
    const note = checkInLine(check, new Date());
    if ($('.focus-note').textContent !== note)
      $('.focus-note').textContent = note;
    $('.focus-ask').hidden = check.asking || !items.length;
    $('.focus-step').hidden = !this.at;
    if (this.at) this.showStep(waiting);
    else
      $('.focus-top').replaceChildren(
        ...advised(items, check.on ? check.advice : null).map((i) =>
          this.item(i)
        )
      );
  }

  item(i: FocusItem): HTMLElement {
    const li = this.querySelector<HTMLTemplateElement>(
      '.item-template'
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const title = li.querySelector<HTMLElement>('.focus-title')!;
    title.textContent = i.title;
    title.addEventListener('click', () => {
      if (!needsAnswer([i]).length) return this.reveal(i);
      this.open(i);
      this.querySelector<HTMLElement>('.focus-next')!.focus();
    });
    li.querySelector('.focus-why')!.textContent = about(i);
    return li;
  }

  showStep(waiting: FocusItem[]) {
    const { index } = this.at!;
    const item = waiting[index];
    const thread = comments.store
      .getState()
      .threads.find((t) => t.id === item.thread);
    if (!thread) return;
    this.querySelector('.focus-place')!.textContent =
      `${index + 1} of ${waiting.length}${item.place ? ` · ${item.place}` : ''}`;
    for (const b of this.querySelectorAll<HTMLButtonElement>(
      '.focus-prev, .focus-next'
    ))
      b.disabled = waiting.length < 2;
    this.querySelector('.focus-said')!.textContent = said(thread);
    const input = this.querySelector('textarea')!;
    const draft = this.drafts.get(thread.id) ?? '';
    if (input.value !== draft) input.value = draft;
    this.querySelector<ThreadActionsComponent>('thread-actions')!.show(thread);
  }
}

/** Why, and where unless its title says that already. */
const about = ({ title, why, place }: FocusItem) =>
  place && !title.includes(place) ? `${why} In ${place}.` : why;

/** The last thing said by someone else, whole. */
function said(t: Thread): string {
  const m = t.messages.findLast((x) => x.author !== 'you') ?? t.messages[0];
  return `${authorLabel(m)}: ${m.text}`;
}

if (!customElements.get(FocusListComponent.tagName)) {
  customElements.define(FocusListComponent.tagName, FocusListComponent);
}
