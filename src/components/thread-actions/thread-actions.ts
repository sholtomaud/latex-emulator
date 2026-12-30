import { BaseComponent } from '../../core/base-component.ts';
import { threadWork } from '../../assistant/threads/thread-work-service.ts';
import { awaitsDecision } from '../../comments/threads.ts';
import type { Thread } from '../../comments/threads.ts';
import template from './thread-actions.html?raw';
import style from './thread-actions.css?raw';

const STATUS = {
  waiting: 'The assistant will get to this next…',
  working: 'The assistant is working on this…',
};

/**
 * Approve and Reject on a suggestion of the assistant's, and what it is
 * doing about it (ADR 0083). Sits in a comment's reply form, in the margin
 * and in the Comments view: what is typed there goes with the decision.
 */
export class ThreadActionsComponent extends BaseComponent {
  static tagName = 'thread-actions';
  thread: Thread | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.hidden = true;
    const on = (button: string, act: (id: string) => void) =>
      this.querySelector(button)!.addEventListener('click', () => {
        if (this.thread) act(this.thread.id);
      });
    /** Take what is typed: the views keep what is still in the box. */
    const take = () => {
      const input = this.closest('form')!.querySelector('textarea')!;
      const { value } = input;
      input.value = '';
      return { value, putBack: () => (input.value = value) };
    };
    on('.thread-approve', (id) => {
      const typed = take();
      if (!threadWork.approve(id, typed.value)) typed.putBack();
    });
    on('.thread-reject', (id) => void threadWork.reject(id, take().value));
    on('.thread-stop', (id) => threadWork.stop(id));
    on('.thread-retry', (id) => threadWork.retry(id));
  }

  /** Needs to be in the page (its template is rendered then). */
  show(thread: Thread) {
    this.thread = thread;
    const open = thread.status === 'open';
    const status = threadWork.status(thread.id);
    const problem = open && !status ? threadWork.problem(thread.id) : '';
    const decide = !status && awaitsDecision(thread);
    const show = (button: string, on: boolean) =>
      (this.querySelector<HTMLElement>(button)!.hidden = !on);
    show('.thread-stop', !!status);
    show('.thread-retry', !!problem);
    show('.thread-approve', decide);
    show('.thread-reject', decide);
    const line = this.querySelector('.thread-status')!;
    const text = status ? STATUS[status] : problem;
    if (line.textContent !== text) line.textContent = text;
    this.hidden = !status && !problem && !decide;
  }
}

if (!customElements.get(ThreadActionsComponent.tagName)) {
  customElements.define(ThreadActionsComponent.tagName, ThreadActionsComponent);
}
