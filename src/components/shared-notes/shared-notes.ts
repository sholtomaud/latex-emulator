import { BaseComponent } from '../../core/base-component.ts';
import { ROLE_NAMES } from '../../assistant/roles.ts';
import type { Note } from '../../assistant/shared/notes.ts';
import { sharedNotes } from '../../assistant/shared/shared-service.ts';
import template from './shared-notes.html?raw';
import style from './shared-notes.css?raw';

/** What the author has told the assistant, to put right or remove (ADR 0099). */
export class SharedNotesComponent extends BaseComponent {
  static tagName = 'shared-notes';

  constructor() {
    super(template, style);
  }

  init() {
    const $ = <T extends HTMLElement>(s: string) => this.querySelector<T>(s)!;
    const text = $<HTMLInputElement>('.notes-add .notes-text');
    const problem = $('.notes-problem');
    const said = async () => {
      problem.textContent =
        (await sharedNotes.add({ text: text.value, at: Date.now() })) ?? '';
      if (!problem.textContent) text.value = '';
    };
    $('.notes-add').addEventListener('submit', (e) => {
      e.preventDefault();
      if (text.value.trim()) void said();
    });
    const show = () => {
      const { notes } = sharedNotes.store.getState();
      $('.notes-title').textContent =
        `What you have told it${notes.length ? ` (${notes.length})` : ''}`;
      const list = $('.notes-list');
      const rows = [...list.children] as HTMLElement[];
      for (const row of rows)
        if (!notes.some((n) => String(n.id) === row.dataset.note)) row.remove();
      // Each keeps its own row, and with it the keyboard.
      for (const note of notes) {
        const row =
          rows.find((r) => r.dataset.note === String(note.id)) ??
          list.appendChild(this.row(note));
        const input = row.querySelector('input')!;
        if (input !== document.activeElement) input.value = note.text;
        input.title = note.role
          ? `Said in ${ROLE_NAMES[note.role]}`
          : 'You wrote this here';
      }
    };
    sharedNotes.store.addEventListener('change', show);
    show();
  }

  row({ id }: Note): HTMLElement {
    const row = this.querySelector<HTMLTemplateElement>(
      '.note-template'
    )!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    row.dataset.note = String(id);
    const input = row.querySelector('input')!;
    input.addEventListener(
      'change',
      () => void sharedNotes.edit(id, input.value)
    );
    row.querySelector('button')!.addEventListener('click', () => {
      // The row goes: the keyboard stays in the list.
      this.querySelector('summary')!.focus();
      void sharedNotes.edit(id, '');
    });
    return row;
  }
}

if (!customElements.get(SharedNotesComponent.tagName)) {
  customElements.define(SharedNotesComponent.tagName, SharedNotesComponent);
}
