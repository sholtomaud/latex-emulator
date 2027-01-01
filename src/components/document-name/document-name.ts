import { BaseComponent } from '../../core/base-component.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './document-name.html?raw';
import style from './document-name.css?raw';

/**
 * The open document's name, renamed in place (#245): Enter or clicking away
 * saves it, Escape doesn't. An empty name is refused (Workspace.rename).
 */
export class DocumentNameComponent extends BaseComponent {
  static tagName = 'document-name';

  constructor() {
    super(template, style);
  }

  init() {
    const button = this.querySelector<HTMLButtonElement>('.name-button')!;
    const text = this.querySelector<HTMLElement>('.name-text')!;
    const input = this.querySelector<HTMLInputElement>('.name-input')!;
    /** The document being renamed. */
    let renaming: string | null = null;

    const open = () => {
      const { documents, activeId } = workspaceStore.getState();
      return documents.find((d) => d.id === activeId);
    };
    const render = () => {
      const doc = open();
      text.textContent = doc?.name ?? '';
      button.hidden = !doc || renaming !== null;
      input.hidden = renaming === null;
    };
    const finish = (save: boolean) => {
      const id = renaming;
      // Hiding the input blurs it, which comes back here.
      if (id === null) return;
      renaming = null;
      render();
      if (save) void workspaceActions.rename(id, input.value);
    };

    button.addEventListener('click', () => {
      const doc = open();
      if (!doc) return;
      renaming = doc.id;
      input.value = doc.name;
      render();
      input.focus();
      input.select();
    });
    input.addEventListener('keydown', (e) => {
      // Enter that only ends an input method's composition isn't ours.
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      e.preventDefault();
      finish(e.key === 'Enter');
      button.focus();
    });
    input.addEventListener('blur', () => finish(true));
    render();
    workspaceStore.addEventListener('change', render);
  }
}

if (!customElements.get(DocumentNameComponent.tagName)) {
  customElements.define(DocumentNameComponent.tagName, DocumentNameComponent);
}
