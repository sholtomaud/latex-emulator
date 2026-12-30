import { BaseComponent } from '../../core/base-component.ts';
import {
  commandsNow,
  keysLabel,
  paletteStore,
  runUiCommand,
} from '../../palette/palette-service.ts';
import { searchCommands } from '../../palette/ui-commands.ts';
import type { ListedCommand } from '../../palette/ui-commands.ts';
import { menuFocusIndex } from '../../util/menu-keys.ts';
import template from './command-list.html?raw';
import style from './command-list.css?raw';

const SAID_MS = 8000;

/**
 * The command list (#218, Ctrl/⌘+Shift+P or F1): every command with its
 * shortcut, found by typing. A combobox: the focus stays in the box while
 * the arrow keys move through the list.
 */
export class CommandListComponent extends BaseComponent {
  static tagName = 'command-list';
  commands: ListedCommand[] = [];
  shown: ListedCommand[] = [];
  chosen = 0;

  constructor() {
    super(template, style);
  }

  init() {
    const dialog = this.querySelector('dialog')!;
    const query = this.querySelector<HTMLInputElement>('.commands-query')!;
    const list = this.querySelector<HTMLUListElement>('.commands-list')!;
    const said = this.querySelector<HTMLElement>('.commands-said')!;
    let timer = 0;

    paletteStore.addEventListener('change', () => {
      const now = paletteStore.getState();
      if (now.open && !dialog.open) {
        this.commands = commandsNow();
        query.value = '';
        this.draw('');
        dialog.showModal();
        query.focus();
      } else if (!now.open && dialog.open) dialog.close();
      if (said.textContent === now.said) return;
      said.textContent = now.said;
      clearTimeout(timer);
      if (now.said)
        timer = window.setTimeout(
          () => paletteStore.setState({ said: '' }),
          SAID_MS
        );
    });
    // Escape closes the dialog itself, which gives the focus back.
    dialog.addEventListener('close', () =>
      paletteStore.setState({ open: false })
    );
    // The dialog's own box is the backdrop's: its content covers the rest.
    dialog.addEventListener('pointerdown', (e) => {
      if (e.target === dialog) dialog.close();
    });

    const run = (command?: ListedCommand) => {
      if (!command) return;
      dialog.close();
      paletteStore.setState({ open: false });
      runUiCommand(command.id);
    };
    query.addEventListener('input', () => this.draw(query.value));
    query.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        run(this.shown[this.chosen]);
        return;
      }
      // Home and End move in the text.
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const next = menuFocusIndex(this.chosen, this.shown.length, e.key);
      e.preventDefault();
      if (this.shown.length) this.choose(next!);
    });
    // The focus stays in the box.
    list.addEventListener('pointerdown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const li = (e.target as Element).closest<HTMLElement>('.command');
      if (li) run(this.shown[[...list.children].indexOf(li)]);
    });
  }

  draw(query: string) {
    const item = this.querySelector<HTMLTemplateElement>('.command-template')!;
    this.shown = searchCommands(this.commands, query);
    this.querySelector('.commands-list')!.replaceChildren(
      ...this.shown.map((c, i) => {
        const li = item.content.firstElementChild!.cloneNode(
          true
        ) as HTMLElement;
        li.id = `command-${i}`;
        li.querySelector('.command-title')!.textContent = c.title;
        li.querySelector('.command-group')!.textContent = c.group;
        li.querySelector('.command-keys')!.textContent = keysLabel(c.keys);
        return li;
      })
    );
    this.querySelector('.commands-none')!.textContent = this.shown.length
      ? ''
      : 'No command has all these words.';
    this.choose(0);
  }

  choose(index: number) {
    this.chosen = index;
    const items = [...this.querySelectorAll<HTMLElement>('.command')];
    for (const [i, li] of items.entries())
      li.setAttribute('aria-selected', String(i === index));
    const query = this.querySelector('.commands-query')!;
    if (items[index]) {
      query.setAttribute('aria-activedescendant', items[index].id);
      items[index].scrollIntoView({ block: 'nearest' });
    } else query.removeAttribute('aria-activedescendant');
  }
}

if (!customElements.get(CommandListComponent.tagName)) {
  customElements.define(CommandListComponent.tagName, CommandListComponent);
}
