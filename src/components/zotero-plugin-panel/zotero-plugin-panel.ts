import { siteUrl } from '../../util/site.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { zoteroPluginStore } from '../../store/zotero-plugin-store.ts';
import type { ZoteroPluginState } from '../../store/zotero-plugin-store.ts';
import { zoteroPluginActions } from '../../references/zotero-plugin-service.ts';
import { pluginStatusText } from '../../references/zotero-plugin.ts';
import { rememberWhere } from '../../storage/vault.ts';
import type { Suggestion } from '../../../zotero-plugin/src/protocol.ts';
import { policy } from '../../policy/policy-service.ts';
import template from './zotero-plugin-panel.html?raw';
import style from './zotero-plugin-panel.css?raw';

/**
 * Get the Zotero plugin, connect (pair) and see its status (ADR 0024).
 * It sits in a closed <details> in References, and only checks for
 * Zotero once that is opened.
 */
export class ZoteroPluginPanelComponent extends BaseComponent {
  static tagName = 'zotero-plugin-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const get = this.querySelector<HTMLAnchorElement>('.zp-get')!;
    get.href = siteUrl('zotero/latex-emulator-zotero.xpi');
    const remember =
      this.querySelector<HTMLInputElement>('.zp-remember-input')!;
    const connect = this.querySelector<HTMLButtonElement>('.zp-connect')!;
    const disconnect = this.querySelector<HTMLButtonElement>('.zp-disconnect')!;
    remember.addEventListener('change', () =>
      zoteroPluginActions.setRemember(remember.checked)
    );
    connect.addEventListener('click', () => void zoteroPluginActions.connect());
    disconnect.addEventListener(
      'click',
      () => void zoteroPluginActions.disconnect()
    );

    const details = this.closest('details');
    if (policy && !policy.services.includes('zotero-app')) {
      (details ?? this).hidden = true;
      return;
    }
    const check = () => {
      if (!details || details.open) void zoteroPluginActions.check();
    };
    details?.addEventListener('toggle', check);
    check();

    const render = ({
      status,
      remember: keep,
      how,
      suggestions,
      suggestionProblem,
    }: ZoteroPluginState) => {
      this.querySelector('.zp-remember-text')!.textContent =
        `Remember this connection ${rememberWhere(how)}`.trim();
      this.querySelector<HTMLElement>('.zp-remember')!.hidden = how === null;
      this.querySelector('.zp-status')!.textContent = pluginStatusText(status);
      const connected = status.state === 'connected';
      const busy = status.state === 'pairing' || status.state === 'checking';
      // Once connected, the install steps have done their job.
      this.querySelector<HTMLElement>('.zp-steps')!.hidden = connected;
      connect.hidden = connected;
      connect.disabled = busy;
      disconnect.hidden = !connected;
      this.renderSuggestions(suggestions, suggestionProblem);
      remember.checked = keep;
      remember.disabled = connected || busy;
    };
    render(zoteroPluginStore.getState());
    zoteroPluginStore.addEventListener('change', ((
      e: CustomEvent<ZoteroPluginState>
    ) => render(e.detail)) as EventListener);
  }

  /** What agents would change in the library: nothing does until Accept. */
  private renderSuggestions(list: Suggestion[], problem: string) {
    this.querySelector<HTMLElement>('.zp-suggested')!.hidden =
      !list.length && !problem;
    this.querySelector('.zp-problem')!.textContent = problem;
    const row = this.querySelector<HTMLTemplateElement>('.zp-suggestion')!;
    const line = (...parts: (string | [tag: string, text: string])[]) => {
      const li = document.createElement('li');
      for (const part of parts) {
        if (typeof part === 'string') li.append(part);
        else {
          const el = document.createElement(part[0]);
          el.textContent = part[1];
          li.append(el);
        }
      }
      return li;
    };
    this.querySelector('.zp-suggestions')!.replaceChildren(
      ...list.map((s) => {
        const li = row.content.firstElementChild!.cloneNode(true) as Element;
        li.querySelector('.zp-item')!.textContent = s.title || s.key;
        li.querySelector('.zp-changes')!.replaceChildren(
          ...(s.kind === 'fix'
            ? s.changes.map((c) =>
                line(
                  `${c.field}: `,
                  ...(c.from ? [['del', c.from] as [string, string], ' '] : []),
                  c.to ? ['ins', c.to] : '(empty)'
                )
              )
            : s.duplicates.map((d) =>
                line(`Merge in “${d.title || d.key}”, and move it to the trash`)
              ))
        );
        li.querySelector('.zp-reason')!.textContent = `${s.reason} (${s.by})`;
        for (const [name, accept] of [
          ['.zp-accept', true],
          ['.zp-reject', false],
        ] as const) {
          const button = li.querySelector<HTMLButtonElement>(name)!;
          button.addEventListener('click', () => {
            for (const b of li.querySelectorAll('button')) b.disabled = true;
            void zoteroPluginActions.decide(s.id, accept);
          });
        }
        return li;
      })
    );
  }
}

if (!customElements.get(ZoteroPluginPanelComponent.tagName)) {
  customElements.define(
    ZoteroPluginPanelComponent.tagName,
    ZoteroPluginPanelComponent
  );
}
