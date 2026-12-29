import { papers, profileRecord } from '../../career/career-service.ts';
import {
  academicCv,
  biosketch,
  shortBios,
  updatePublications,
} from '../../career/cv.ts';
import type { CvInput } from '../../career/cv.ts';
import { PROFILE_TEXTS } from '../../career/profile.ts';
import { myWorks } from '../../career/works.ts';
import type { Work } from '../../career/works.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { webUrl } from '../../literature/paper.ts';
import { orcidOf } from '../../provenance/details.ts';
import { bibStore } from '../../store/bib-store.ts';
import { documentStore } from '../../store/document-store.ts';
import { requestEdits } from '../../store/editor-bridge.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import { chooseVenue } from '../../submission/submission-service.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './cv-dialog.html?raw';
import style from './cv-dialog.css?raw';

type Field = HTMLInputElement | HTMLTextAreaElement;

/** The author's CV, bios and biosketch text (ADR 0062). */
export class CvDialogComponent extends BaseComponent {
  static tagName = 'cv-dialog';
  dialog!: HTMLDialogElement;

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  init() {
    this.dialog = this.$('dialog');
    const on = (selector: string, act: () => unknown) =>
      this.$(selector).addEventListener('click', () => void act());
    on('.cv-open', () => this.open());
    on('.cv-close', () => this.dialog.close());
    const form = this.$('.cv-form');
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('change', (e) => this.save(e.target as Field));
    on('.cv-academic', () => this.make('CV', academicCv(this.input())));
    on('.cv-nih', () =>
      this.make(
        'NIH biosketch text',
        biosketch('nih', this.input()),
        'nih-biosketch'
      )
    );
    on('.cv-nsf', () =>
      this.make('NSF biosketch text', biosketch('nsf', this.input()))
    );
    on('.cv-update', () => {
      const { source } = documentStore.getState();
      const edit = updatePublications(source, this.input());
      this.say(
        !edit
          ? 'The open document has no publications list from here. Open your CV first.'
          : edit.text === source.slice(edit.start, edit.end)
            ? 'The publications are up to date.'
            : requestEdits([edit])
              ? 'Updated the publications in the open document.'
              : 'The document can’t be edited now.'
      );
    });
    const copy = (button: string, from: string) =>
      on(button, async () => {
        const field = this.$<HTMLTextAreaElement>(from);
        try {
          await navigator.clipboard.writeText(field.value);
          this.say('Copied.');
        } catch {
          field.select();
          this.say('Press Ctrl/⌘+C to copy the selected text.');
        }
      });
    copy('.cv-copy-line', '.cv-line');
    copy('.cv-copy-paragraph', '.cv-paragraph');
  }

  async open() {
    if (this.dialog.open) return;
    await Promise.all([papers.load(), profileRecord.load()]);
    const { profile } = profileRecord.store.getState();
    for (const name of PROFILE_TEXTS)
      this.$<Field>(`[name="${name}"]`).value = profile[name];
    this.say('');
    this.show();
    this.dialog.showModal();
  }

  save(field: Field) {
    let value = field.value.trim();
    const wrong =
      (field.name === 'orcid' && value && !(value = orcidOf(value))) ||
      (field.name === 'website' && value && !(value = webUrl(value)));
    if (wrong) {
      field.focus();
      return this.say(
        field.name === 'orcid'
          ? 'That ORCID iD has a wrong digit.'
          : 'Enter the whole web address, with https://.'
      );
    }
    this.say('');
    // The record changes at once, so what is shown next is up to date.
    void profileRecord.save({ [field.name]: value }).then(() => this.show());
  }

  say(text: string) {
    this.$('.cv-status').textContent = text;
  }

  found = (): Work[] =>
    myWorks(
      bibStore.getState().sources,
      profileRecord.store.getState().profile
    );

  input(): CvInput {
    const { profile } = profileRecord.store.getState();
    const { documents } = workspaceStore.getState();
    return {
      profile,
      works: this.found().filter((w) => !profile.leaveOut.includes(w.key)),
      papers: papers.list(documents),
    };
  }

  async make(name: string, source: string, pack?: string) {
    if (!profileRecord.store.getState().profile.name) {
      this.$('[name="name"]').focus();
      return this.say('Enter your name first.');
    }
    this.dialog.close();
    await workspaceActions.createFrom(name, source);
    if (pack) chooseVenue(pack);
  }

  show() {
    const { profile } = profileRecord.store.getState();
    const found = this.found();
    this.$('.cv-found').textContent = !profile.name
      ? 'Enter your name to find them in your references.'
      : found.length
        ? 'Found by your last name and first initial. Untick any that aren’t yours.'
        : 'None of the works in your references has you as an author.';
    this.$('.cv-works').replaceChildren(
      ...found.map((w) => {
        const li = document.createElement('li');
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !profile.leaveOut.includes(w.key);
        box.addEventListener('change', () => {
          const { leaveOut } = profileRecord.store.getState().profile;
          const rest = leaveOut.filter((k) => k !== w.key);
          void profileRecord
            .save({ leaveOut: box.checked ? rest : [...rest, w.key] })
            .then(() => this.showBios());
        });
        label.append(
          box,
          [w.title, w.venue, w.year].filter(Boolean).join(', ')
        );
        li.append(label);
        return li;
      })
    );
    this.showBios();
  }

  showBios() {
    const input = this.input();
    const { line, paragraph } = input.profile.name
      ? shortBios(input)
      : { line: '', paragraph: '' };
    this.$<HTMLTextAreaElement>('.cv-line').value = line;
    this.$<HTMLTextAreaElement>('.cv-paragraph').value = paragraph;
  }
}

if (!customElements.get(CvDialogComponent.tagName)) {
  customElements.define(CvDialogComponent.tagName, CvDialogComponent);
}
