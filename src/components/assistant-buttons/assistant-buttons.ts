import { BaseComponent } from '../../core/base-component.ts';
import {
  reviewShown,
  runUiCommand,
  showKeys,
} from '../../palette/palette-service.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './assistant-buttons.html?raw';
import style from './assistant-buttons.css?raw';

/**
 * A button for each of the assistant's panels (#249): the chat, the plan,
 * and the comments and changes, in a part of the toolbar of their own.
 */
export class AssistantButtonsComponent extends BaseComponent {
  static tagName = 'assistant-buttons';

  constructor() {
    super(template, style);
  }

  init() {
    showKeys(this);
    const chat = this.querySelector<HTMLButtonElement>('.assistant-toggle')!;
    chat.addEventListener('click', () => workspaceActions.toggleAssistant());
    const plan = this.querySelector<HTMLButtonElement>('.plan-toggle')!;
    plan.addEventListener('click', () => workspaceActions.showView('plan'));
    const review = this.querySelector<HTMLButtonElement>('.review-toggle')!;
    review.addEventListener('click', () => runUiCommand('toggle-review'));

    const expanded = (button: HTMLElement, open: boolean) =>
      button.setAttribute('aria-expanded', String(open));
    const render = () => {
      const ui: UiState = uiStore.getState();
      expanded(chat, ui.assistantOpen);
      expanded(plan, ui.explorerOpen && ui.sideView === 'plan');
      const { cards, view } = reviewShown();
      expanded(review, cards || view);
    };
    render();
    uiStore.addEventListener('change', render);
    // The cards also come and go with what there is to show, and the room.
    new MutationObserver(render).observe(
      this.closest('.shell')!.querySelector('.panes')!,
      { subtree: true, attributeFilter: ['hidden'] }
    );
  }
}

if (!customElements.get(AssistantButtonsComponent.tagName)) {
  customElements.define(
    AssistantButtonsComponent.tagName,
    AssistantButtonsComponent
  );
}
