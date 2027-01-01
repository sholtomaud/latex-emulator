import { BaseComponent } from '../../core/base-component.ts';
import { assistant } from '../../assistant/assistant-service.ts';
import { aboutEdit } from '../../assistant/edits.ts';
import type { ProposedEdit } from '../../assistant/edits.ts';
import { documentStore } from '../../store/document-store.ts';
import template from './edit-reply.html?raw';
import style from './edit-reply.css?raw';

/**
 * A reply box on an edit proposed in the chat (ADR 0092). The reply is the
 * chat's next message, and says which edit it is about. The edit waits.
 */
export class EditReplyComponent extends BaseComponent {
  static tagName = 'edit-reply';
  edit: ProposedEdit | null = null;

  constructor() {
    super(template, style);
  }

  /** One question at a time: what is typed stays until it can be asked. */
  showBusy = () => {
    const button = this.querySelector<HTMLButtonElement>('.edit-reply-send')!;
    button.disabled = assistant.store.getState().streaming;
    button.title = button.disabled
      ? 'Wait for the assistant to finish, or stop it'
      : '';
  };

  connectedCallback() {
    super.connectedCallback();
    assistant.store.addEventListener('change', this.showBusy);
    this.showBusy();
  }

  disconnectedCallback() {
    assistant.store.removeEventListener('change', this.showBusy);
  }

  init() {
    const input = this.querySelector('textarea')!;
    const send = () => {
      if (!this.edit || !input.value.trim()) return;
      if (assistant.store.getState().streaming) return;
      const text = aboutEdit(this.edit, input.value);
      input.value = '';
      void assistant.send(text, documentStore.getState().source);
    };
    this.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      send();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      send();
    });
  }
}

if (!customElements.get(EditReplyComponent.tagName)) {
  customElements.define(EditReplyComponent.tagName, EditReplyComponent);
}
