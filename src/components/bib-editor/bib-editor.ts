import { BaseComponent } from '../../core/base-component.ts';
import { parseBib } from '../../latex/bibtex/bib-parser.ts';
import { bibStore } from '../../store/bib-store.ts';
import { debounce } from '../../util/debounce.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './bib-editor.html?raw';
import style from './bib-editor.css?raw';

const PROBLEMS = 5;

/** What BibTeX makes of the text, in a line or two. */
function about(text: string): string {
  const { entries, warnings } = parseBib(text);
  const problems = warnings
    // Month names and the like: the bibliography style defines them.
    .filter((w) => !w.startsWith('Warning--string name'))
    .map((w) =>
      w.replace(
        /^Repeated entry---line (\d+): (.*)/,
        'Line $1 repeats the key $2, so BibTeX skips it'
      )
    );
  return [
    `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}.`,
    ...problems.slice(0, PROBLEMS).map((p) => `${p}.`),
    ...(problems.length > PROBLEMS
      ? [`And ${problems.length - PROBLEMS} more.`]
      : []),
  ].join(' ');
}

/** A .bib file's text in a dialog (ADR 0100). Saved only by Save. */
export class BibEditorComponent extends BaseComponent {
  static tagName = 'bib-editor';
  name: string | null = null;
  /** The file as it was read, and as it is in the editor. */
  base = '';
  text = '';
  editor: { focus(): void; dispose(): void } | null = null;
  describe = debounce(() => this.showAbout(), 300);

  constructor() {
    super(template, style);
  }

  init() {
    const dialog = this.querySelector('dialog')!;
    bibStore.addEventListener('change', () => {
      const { editing } = bibStore.getState();
      if (editing !== this.name) void this.open(editing);
    });
    this.querySelector('.bib-editor-save')!.addEventListener(
      'click',
      () => void this.save()
    );
    this.querySelector('.bib-editor-close')!.addEventListener('click', () =>
      this.leave()
    );
    dialog.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void this.save();
      }
      if (e.key !== 'Escape') return;
      // In the editor it closes the search box, not the dialog.
      const inEditor = (e.target as Element).closest('.host');
      e.preventDefault();
      if (!inEditor) this.leave();
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.leave();
    });
    dialog.addEventListener('close', () => workspaceActions.editBib(null));
  }

  async open(name: string | null) {
    const dialog = this.querySelector('dialog')!;
    this.editor?.dispose();
    this.editor = null;
    this.name = name;
    if (name === null) return dialog.close();
    this.base = this.text = bibStore.getState().sources[name] ?? '';
    this.querySelector('.bib-editor-title')!.textContent = `${name}.bib`;
    this.showAbout();
    this.say('');
    dialog.showModal();
    const { createBibEditor } = await import('../../language/monaco.ts');
    if (this.name !== name || this.editor) return;
    this.editor = createBibEditor(
      this.querySelector<HTMLElement>('.host')!,
      this.text,
      `${name}.bib source`,
      (text) => {
        this.text = text;
        this.say('');
        this.describe();
      }
    );
    this.editor.focus();
  }

  showAbout() {
    this.querySelector('.bib-editor-about')!.textContent = about(this.text);
  }

  say(status: string) {
    this.querySelector('.bib-editor-status')!.textContent = status;
    const save = this.querySelector<HTMLButtonElement>('.bib-editor-save')!;
    save.disabled = this.text === this.base;
    save.textContent = 'Save';
  }

  async save() {
    const { name, text } = this;
    if (name === null || text === this.base) return;
    const problem = await workspaceActions.saveBib(name, this.base, text);
    if (this.name !== name) return;
    if (!problem) {
      this.base = text;
      this.say('Saved.');
    } else if (problem === 'changed') {
      // Saving again is meant.
      this.base = bibStore.getState().sources[name] ?? '';
      this.say(
        `${name}.bib has changed since you opened it: a reference was added, or it was merged. Save again to replace it with this text.`
      );
    } else
      this.say(
        'It couldn’t be saved. Copy your text somewhere safe, then reload the page.'
      );
  }

  leave() {
    if (
      this.text === this.base ||
      confirm(`Close ${this.name}.bib without saving your changes?`)
    )
      this.querySelector('dialog')!.close();
  }
}

if (!customElements.get(BibEditorComponent.tagName)) {
  customElements.define(BibEditorComponent.tagName, BibEditorComponent);
}
