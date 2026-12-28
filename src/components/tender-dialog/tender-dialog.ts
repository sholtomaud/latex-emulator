import { BaseComponent } from '../../core/base-component.ts';
import { findRequirements } from '../../tender/requirements.ts';
import type { Requirement } from '../../tender/requirements.ts';
import {
  addToDocument,
  readTender,
  startResponse,
} from '../../tender/tender-service.ts';
import template from './tender-dialog.html?raw';
import style from './tender-dialog.css?raw';

/**
 * "Answer a tender" (ADR 0072): the buyer's text in, the requirements found
 * in it to look through, and a response or a compliance matrix out.
 */
export class TenderDialogComponent extends BaseComponent {
  static tagName = 'tender-dialog';
  dialog!: HTMLDialogElement;
  text!: HTMLTextAreaElement;
  name!: HTMLInputElement;
  found: Requirement[] = [];

  constructor() {
    super(template, style);
  }

  init() {
    this.dialog = this.querySelector('dialog')!;
    this.text = this.querySelector('.tender-text')!;
    this.name = this.querySelector('.tender-name')!;
    const input = this.querySelector<HTMLInputElement>('.tender-input')!;
    const on = (selector: string, run: () => void) =>
      this.querySelector(selector)!.addEventListener('click', run);
    on('.tender-choose', () => input.click());
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      if (files.length) void this.read(files);
    });
    this.text.addEventListener('input', () => this.clear());
    on('.tender-find', () => this.find());
    on('.tender-close', () => this.dialog.close());
    on('.tender-add', () => {
      if (addToDocument(this.chosen())) this.dialog.close();
      else this.say('This document can’t be edited here.');
    });
    on('.tender-start', () => {
      const chosen = this.chosen();
      this.dialog.close();
      void startResponse(this.name.value.trim() || 'the tender', chosen);
    });
  }

  open() {
    this.text.value = '';
    this.name.value = '';
    this.clear();
    this.dialog.showModal();
  }

  say(text: string) {
    this.querySelector('.tender-status')!.textContent = text;
  }

  clear() {
    this.found = [];
    this.say('');
    this.querySelector('.tender-list')!.replaceChildren();
    this.offer(false);
  }

  offer(shown: boolean) {
    for (const button of this.querySelectorAll<HTMLElement>(
      '.tender-add, .tender-start'
    ))
      button.hidden = !shown;
  }

  async read(files: File[]) {
    const { text, problems } = await readTender(files);
    if (text) {
      this.text.value = text;
      this.name.value ||= files[0].name.replace(/\.[^.]+$/, '');
      this.find();
    }
    if (problems.length)
      this.say(
        [
          ...problems,
          this.querySelector('.tender-status')!.textContent ?? '',
        ].join(' ')
      );
  }

  find() {
    this.clear();
    this.found = findRequirements(this.text.value);
    const n = this.found.length;
    this.say(
      n
        ? `Found ${n} ${n === 1 ? 'requirement' : 'requirements'}. Untick what isn’t one, and check the tender for any that were missed.`
        : 'Found no requirements. They are clauses that say must, shall or should, or ask you to describe or provide something.'
    );
    this.offer(n > 0);
    this.querySelector('.tender-list')!.replaceChildren(
      ...this.found.map((r) => this.item(r))
    );
  }

  chosen(): Requirement[] {
    const boxes = this.querySelectorAll<HTMLInputElement>('.tender-list input');
    return this.found.filter((_, i) => boxes[i].checked);
  }

  item(r: Requirement): HTMLElement {
    const from = this.querySelector<HTMLTemplateElement>(
      '.tender-item-template'
    )!;
    const li = (from.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLElement;
    li.querySelector('.tender-id')!.textContent = r.id;
    li.querySelector('.tender-words')!.textContent = r.text;
    li.querySelector('.tender-kind')!.textContent =
      (r.kind === 'must' ? 'Must' : 'Should') + (r.limit ? `, ${r.limit}` : '');
    li.querySelector('input')!.addEventListener('change', () =>
      this.offer(this.chosen().length > 0)
    );
    return li;
  }
}

if (!customElements.get(TenderDialogComponent.tagName)) {
  customElements.define(TenderDialogComponent.tagName, TenderDialogComponent);
}
