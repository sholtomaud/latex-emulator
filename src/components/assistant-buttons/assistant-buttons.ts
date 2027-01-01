import { BaseComponent } from '../../core/base-component.ts';
import { showKeys } from '../../palette/palette-service.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './assistant-buttons.html?raw';
import style from './assistant-buttons.css?raw';

/** The assistant's button, in a part of the toolbar of its own (#254). */
export class AssistantButtonsComponent extends BaseComponent {
  static tagName = 'assistant-buttons';

  constructor() {
    super(template, style);
  }

  init() {
    showKeys(this);
    const chat = this.querySelector<HTMLButtonElement>('.assistant-toggle')!;
    chat.addEventListener('click', () => workspaceActions.toggleAssistant());
    const render = ({ assistantOpen }: UiState) =>
      chat.setAttribute('aria-expanded', String(assistantOpen));
    render(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) =>
      render(e.detail)) as EventListener);
  }
}

if (!customElements.get(AssistantButtonsComponent.tagName)) {
  customElements.define(
    AssistantButtonsComponent.tagName,
    AssistantButtonsComponent
  );
}
