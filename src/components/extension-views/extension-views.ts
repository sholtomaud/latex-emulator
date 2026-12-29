import { BaseComponent } from '../../core/base-component.ts';
import { extensions, showView } from '../../extensions/extensions-service.ts';
import { uiStore } from '../../store/ui-store.ts';
import { extensionView } from '../../util/side-views.ts';
import template from './extension-views.html?raw';
import style from './extension-views.css?raw';

/**
 * The extension's view chosen in the activity bar (ADR 0069). Its frame is
 * there only while it shows: a closed view runs nothing.
 */
export class ExtensionViewsComponent extends BaseComponent {
  static tagName = 'extension-views';
  /** The view and version in the frame now; '' for none. */
  shown = '';
  close: Promise<() => void> | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.show();
    uiStore.addEventListener('change', () => this.show());
    extensions.store.addEventListener('change', () => this.show());
  }

  show() {
    const { explorerOpen, sideView } = uiStore.getState();
    const panel = this.querySelector<HTMLElement>('.extension-view')!;
    const found = extensions
      .active()
      .flatMap((manifest) => manifest.views.map((view) => ({ manifest, view })))
      .find((x) => extensionView(x.manifest.id, x.view.id) === sideView);
    panel.hidden = !found;
    const now =
      found && explorerOpen ? `${sideView} ${found.manifest.version}` : '';
    if (now === this.shown) return;
    this.shown = now;
    void this.close?.then((close) => close());
    this.close = null;
    if (!found || !now) return;
    panel.setAttribute('aria-label', found.view.title);
    this.close = showView(found.manifest, found.view, panel);
  }
}

if (!customElements.get(ExtensionViewsComponent.tagName)) {
  customElements.define(
    ExtensionViewsComponent.tagName,
    ExtensionViewsComponent
  );
}
