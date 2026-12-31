import { BaseComponent } from '../../core/base-component.ts';
import type {
  Extension,
  ExtensionsState,
} from '../../extensions/controller.ts';
import {
  extensions,
  extensionsAllowed,
} from '../../extensions/extensions-service.ts';
import { permissionWords } from '../../extensions/manifest.ts';
import type { ExtensionManifest } from '../../extensions/manifest.ts';
import { DICTATION_ID } from '../../extensions/builtin/dictation.ts';
import '../dictation-status/dictation-status.ts';
import template from './extensions-panel.html?raw';
import style from './extensions-panel.css?raw';

const lines = (texts: string[]) =>
  texts.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  });

/** What an extension adds, in a few words. */
function adds(m: ExtensionManifest): string {
  const kinds = [
    [m.checkers, 'checker'],
    [m.commands, 'command'],
    [m.views, 'view'],
    [m.tools, 'assistant tool'],
    [m.packs, 'submission pack'],
    [m.styles, 'style profile'],
  ] as const;
  return kinds
    .filter(([list]) => list.length)
    .map(([list, one]) => `${list.length} ${one}${list.length > 1 ? 's' : ''}`)
    .join(', ');
}

/**
 * The Extensions view (ADR 0069): which are on, what each may do, and
 * adding one from a file once the author has agreed to that.
 */
export class ExtensionsPanelComponent extends BaseComponent {
  static tagName = 'extensions-panel';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends Element>(s: string) => this.querySelector<T>(s)!;
    const file = $<HTMLInputElement>('.extension-file');
    const pending = $<HTMLFormElement>('.extension-pending');
    const add = $<HTMLButtonElement>('.add-file');
    add.hidden = !extensionsAllowed();
    add.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const [chosen] = file.files ?? [];
      file.value = '';
      if (chosen)
        await extensions.open(new Uint8Array(await chosen.arrayBuffer()));
    });
    pending.addEventListener('submit', (e) => {
      e.preventDefault();
      void extensions.add();
    });
    $('.pending-cancel').addEventListener('click', () => extensions.cancel());

    let asked: ExtensionsState['pending'] = null;
    const show = (s: ExtensionsState) => {
      $('.extensions-status').textContent = extensionsAllowed()
        ? s.status
        : 'Your organisation has turned extensions off.';
      const p = s.pending;
      pending.hidden = !p;
      if (p && p !== asked) {
        const { name, version, publisher, description } = p.manifest;
        $('.pending-title').textContent = p.replaces
          ? `Replace ${name} ${p.replaces.version} with ${version}?`
          : `Add ${name} ${version}?`;
        $('.pending-about').textContent = `${description} By ${publisher}.`;
        $<HTMLElement>('.pending-more').hidden = !p.asksForMore;
        $('.pending-permissions').replaceChildren(
          ...lines(permissionWords(p.manifest))
        );
        $('.pending-add').textContent = p.replaces ? 'Replace' : 'Add';
        $<HTMLButtonElement>('.pending-add').focus();
      }
      asked = p;
      this.list(s.extensions);
    };
    show(extensions.store.getState());
    extensions.store.addEventListener('change', ((
      e: CustomEvent<ExtensionsState>
    ) => show(e.detail)) as EventListener);
  }

  listed = '';

  list(all: Extension[]) {
    // A button being used must stay while something else changes.
    const now = JSON.stringify(
      all.map((e) => [e.manifest.id, e.manifest.version, e.enabled, e.problem])
    );
    if (now === this.listed) return;
    this.listed = now;
    this.querySelector('.extension-list')!.replaceChildren(
      ...all.map((e) => this.item(e))
    );
  }

  item({ manifest: m, shipped, enabled, problem }: Extension): HTMLElement {
    const li = this.querySelector<HTMLTemplateElement>(
      '.extension-template'
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const box = li.querySelector('input')!;
    box.checked = enabled;
    box.addEventListener(
      'change',
      () => void extensions.enable(m.id, box.checked)
    );
    li.querySelector('.extension-name')!.textContent = m.name;
    li.querySelector('.extension-meta')!.textContent =
      `${m.version} · ${m.publisher} · ${shipped ? 'comes with the app' : 'added by you'}`;
    li.querySelector('.extension-about')!.textContent =
      `${m.description} Adds: ${adds(m) || 'nothing'}.`;
    li.querySelector('.extension-permissions')!.replaceChildren(
      ...lines(permissionWords(m))
    );
    const wrong = li.querySelector<HTMLElement>('.extension-problem')!;
    wrong.hidden = !problem || !enabled;
    wrong.textContent = `Stopped: ${problem}`;

    const actions = li.querySelector('.extension-actions')!;
    // Its model downloads while this view is what the author looks at.
    if (m.id === DICTATION_ID && enabled)
      actions.before(document.createElement('dictation-status'));
    const button = (text: string, act: () => void, title = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'extensions-button';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', act);
      actions.append(b);
      return b;
    };
    if (enabled && problem)
      button('Start again', () => void extensions.enable(m.id, true));
    if (enabled && !problem)
      for (const c of m.commands)
        button(
          c.title,
          async () => {
            const said = await extensions.command(m.id, c.id);
            this.querySelector('.extensions-status')!.textContent = said;
          },
          c.about
        );
    if (!shipped)
      button('Remove', () => void extensions.remove(m.id)).setAttribute(
        'aria-label',
        `Remove ${m.name}`
      );
    return li;
  }
}

if (!customElements.get(ExtensionsPanelComponent.tagName)) {
  customElements.define(
    ExtensionsPanelComponent.tagName,
    ExtensionsPanelComponent
  );
}
