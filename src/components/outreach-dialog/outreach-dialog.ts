import { BaseComponent } from '../../core/base-component.ts';
import { PIECES, lengthText } from '../../outreach/pieces.ts';
import type { Piece } from '../../outreach/pieces.ts';
import { documentStore } from '../../store/document-store.ts';
import template from './outreach-dialog.html?raw';
import style from './outreach-dialog.css?raw';

type Service = typeof import('../../outreach/outreach-service.ts');

/** What makes a paper known, drafted for the author to edit (ADR 0062). */
export class OutreachDialogComponent extends BaseComponent {
  static tagName = 'outreach-dialog';
  dialog!: HTMLDialogElement;
  service: Service | null = null;
  rows = new Map<Piece, HTMLDetailsElement>();

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  init() {
    this.dialog = this.$('dialog');
    this.$('.kit-open').addEventListener('click', () => void this.open());
    this.$('.kit-close').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => this.service?.kit.stop());
    const notes = this.$<HTMLTextAreaElement>('.kit-notes');
    notes.addEventListener(
      'input',
      () => void this.service?.kit.setNotes(notes.value)
    );
  }

  async open() {
    if (!this.service) {
      this.service = await import('../../outreach/outreach-service.ts');
      this.$('.kit-pieces').replaceChildren(
        ...PIECES.map((p) => this.row(p, this.service!))
      );
      this.service.kit.store.addEventListener('change', () => this.show());
    }
    const { openKit, link, kit } = this.service;
    const name = await openKit();
    if (name === null || this.dialog.open) return;
    this.$('.kit-for').textContent = `For “${name}”.`;
    const to = link();
    this.$('.kit-link').textContent = to
      ? `Readers are sent to ${to}`
      : 'It has no DOI or archived copy yet, so drafts say [LINK]. Versions, “Timestamp or deposit”, can give it one.';
    this.$<HTMLTextAreaElement>('.kit-notes').value =
      kit.store.getState().kit?.notes ?? '';
    this.say('');
    this.show();
    this.dialog.showModal();
  }

  say(text: string) {
    this.$('.kit-status').textContent = text;
  }

  row(piece: Piece, service: Service): HTMLDetailsElement {
    const { kit } = service;
    const row = this.$<HTMLTemplateElement>(
      '.kit-piece-template'
    ).content.firstElementChild!.cloneNode(true) as HTMLDetailsElement;
    const part = <T extends HTMLElement>(cls: string) =>
      row.querySelector<T>(cls)!;
    part('.kit-name').textContent = piece.name;
    part('.kit-about').textContent = piece.about;
    const text = part<HTMLTextAreaElement>('.kit-text');
    text.setAttribute('aria-label', piece.name);
    text.rows = piece.limit && piece.limit < 1000 ? 4 : 10;
    text.addEventListener('input', () => void kit.edit(piece.id, text.value));
    const on = (cls: string, act: () => unknown) =>
      part(cls).addEventListener('click', () => void act());
    on('.kit-draft', () => {
      this.say('');
      if (kit.store.getState().drafting === piece.id) kit.stop();
      else void kit.draft(piece.id);
    });
    on('.kit-swap', () => kit.swap(piece.id));
    on('.kit-copy', async () => {
      try {
        await navigator.clipboard.writeText(text.value);
        this.say(`Copied: ${piece.name}.`);
      } catch {
        text.select();
        this.say('Press Ctrl/⌘+C to copy the selected text.');
      }
    });
    const compose = part<HTMLAnchorElement>('.kit-compose');
    if (piece.compose)
      compose.textContent = `Open ${new URL(piece.compose).host} with it`;
    compose.setAttribute(
      'aria-label',
      `Open ${piece.name} on its site, to post it yourself`
    );
    const make = part('.kit-make');
    if (piece.id === 'visual') {
      make.textContent = 'Make the page';
      on('.kit-make', async () => {
        const words = text.value;
        this.dialog.close();
        await service.makeVisual(words);
      });
    } else if (piece.id === 'talk') {
      make.textContent = 'Download slides (.tex, Beamer)';
      on('.kit-make', () => service.downloadSlides(text.value));
    }
    this.rows.set(piece, row);
    return row;
  }

  show() {
    if (!this.service) return;
    const { kit, drafting, problem } = this.service.kit.store.getState();
    this.$('.kit-problem').textContent = problem;
    for (const [piece, row] of this.rows) {
      const saved = kit?.pieces[piece.id];
      const words = saved?.text ?? '';
      const part = <T extends HTMLElement>(cls: string) =>
        row.querySelector<T>(cls)!;
      const text = part<HTMLTextAreaElement>('.kit-text');
      if (text.value !== words) text.value = words;
      const busy = drafting === piece.id;
      text.readOnly = busy;
      part('.kit-state').textContent = busy
        ? 'Writing…'
        : words.trim()
          ? 'Drafted'
          : '';
      const draft = part<HTMLButtonElement>('.kit-draft');
      draft.textContent = busy
        ? 'Stop'
        : words.trim()
          ? 'Draft again'
          : 'Draft';
      draft.disabled = !!drafting && !busy;
      part('.kit-length').textContent = lengthText(piece, words);
      part('.kit-check').textContent = this.checks(words);
      part('.kit-swap').hidden = saved?.before === undefined;
      const empty = !words.trim();
      part('.kit-copy').hidden = empty;
      part('.kit-make').hidden =
        empty || (piece.id !== 'visual' && piece.id !== 'talk');
      const compose = part<HTMLAnchorElement>('.kit-compose');
      compose.hidden = empty || !piece.compose;
      if (piece.compose)
        compose.href = piece.compose + encodeURIComponent(words);
    }
  }

  checks(words: string): string {
    if (!words.trim() || !documentStore.getState().source) return '';
    const { strays, gaps } = this.service!.check(words);
    return [
      strays.length && `Not in the paper: ${strays.join(', ')}.`,
      gaps.length && `Still to fill in: ${gaps.join(', ')}.`,
    ]
      .filter(Boolean)
      .join(' ');
  }
}

if (!customElements.get(OutreachDialogComponent.tagName)) {
  customElements.define(
    OutreachDialogComponent.tagName,
    OutreachDialogComponent
  );
}
