import { BaseComponent } from '../../core/base-component.ts';
import {
  commandsNow,
  keysLabel,
  paletteStore,
  recentCommands,
  runFromList,
} from '../../palette/palette-service.ts';
import { splitRecent } from '../../palette/recent.ts';
import { searchCommands } from '../../palette/ui-commands.ts';
import type { ListedCommand } from '../../palette/ui-commands.ts';
import { menuFocusIndex } from '../../util/menu-keys.ts';
import template from './command-list.html?raw';
import style from './command-list.css?raw';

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
          now.saidFor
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
      runFromList(command.id);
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
      if (li) run(this.shown[this.rows().indexOf(li)]);
    });
  }

  rows = () => [...this.querySelectorAll<HTMLElement>('.command')];

  /** The commands found, or all of them with the last ones used on top. */
  draw(query: string) {
    const clone = (template: string) =>
      this.querySelector<HTMLTemplateElement>(
        template
      )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const { recent, rest } = splitRecent(
      searchCommands(this.commands, query),
      query.trim() ? [] : recentCommands()
    );
    this.shown = [...recent, ...rest];
    const rows = this.shown.map((c, i) => {
      const li = clone('.command-template');
      li.id = `command-${i}`;
      li.querySelector('.command-title')!.textContent = c.title;
      li.querySelector('.command-group')!.textContent = c.group;
      li.querySelector('.command-keys')!.textContent = keysLabel(c.keys);
      return li;
    });
    const list = this.querySelector('.commands-list')!;
    list.replaceChildren(...rows.slice(recent.length));
    if (recent.length) {
      const top = clone('.commands-recent-template');
      top.querySelector('ul')!.append(...rows.slice(0, recent.length));
      list.prepend(top);
    }
    this.querySelector('.commands-none')!.textContent = this.shown.length
      ? ''
      : 'No command has all these words.';
    this.choose(0);
  }

  choose(index: number) {
    this.chosen = index;
    const items = this.rows();
    for (const [i, li] of items.entries())
      li.setAttribute('aria-selected', String(i === index));
    const query = this.querySelector('.commands-query')!;
    if (items[index]) {
      query.setAttribute('aria-activedescendant', items[index].id);
      // At the top, show the heading too.
      if (index) items[index].scrollIntoView({ block: 'nearest' });
      else this.querySelector('.commands-list')!.scrollTop = 0;
    } else query.removeAttribute('aria-activedescendant');
  }
}

if (!customElements.get(CommandListComponent.tagName)) {
  customElements.define(CommandListComponent.tagName, CommandListComponent);
}
