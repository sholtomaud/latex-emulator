import { BaseComponent } from '../../core/base-component.ts';
import type { Finding } from '../../submission/finding.ts';
import type { Format } from '../../templates/switch.ts';
import { FORMATS, TEMPLATES } from '../../templates/templates.ts';
import type { Template } from '../../templates/templates.ts';
import {
  applySwitch,
  planSwitch,
  startFrom,
} from '../../templates/template-service.ts';
import type { SwitchPlan } from '../../templates/template-service.ts';
import '../tender-dialog/tender-dialog.ts';
import type { TenderDialogComponent } from '../tender-dialog/tender-dialog.ts';
import template from './template-dialog.html?raw';
import style from './template-dialog.css?raw';

const KINDS = { error: 'Fix', warning: 'Check', info: 'Done' } as const;

/**
 * The template gallery (ADR 0048): start a document from a template, or
 * switch the open one to another format after seeing what that changes.
 */
export class TemplateDialogComponent extends BaseComponent {
  static tagName = 'template-dialog';
  dialog!: HTMLDialogElement;
  format!: HTMLSelectElement;
  apply!: HTMLButtonElement;
  plan: SwitchPlan | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.dialog = this.querySelector('dialog')!;
    this.format = this.querySelector('.templates-format')!;
    this.apply = this.querySelector('.templates-apply')!;
    this.querySelector('.templates-list')!.append(
      ...TEMPLATES.map((t) => this.item(t))
    );
    this.format.append(
      ...FORMATS.map(({ id, name }) => {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = name;
        return option;
      })
    );
    this.format.addEventListener('change', () => this.clear());
    this.querySelector('.templates-plan')!.addEventListener(
      'click',
      () => void this.preview()
    );
    this.apply.addEventListener('click', () => {
      if (!this.plan) return;
      if (applySwitch(this.plan)) this.dialog.close();
      else
        this.say(
          'The document changed, or can’t be edited here. Look at the changes again.'
        );
    });
    this.querySelector('.templates-answer')!.addEventListener('click', () => {
      this.dialog.close();
      this.querySelector<TenderDialogComponent>('tender-dialog')!.open();
    });
    this.querySelector('.templates-close')!.addEventListener('click', () =>
      this.dialog.close()
    );
  }

  open() {
    this.clear();
    this.dialog.showModal();
  }

  say(text: string) {
    this.querySelector('.templates-status')!.textContent = text;
  }

  clear() {
    this.plan = null;
    this.apply.hidden = true;
    this.say('');
    this.querySelector('.templates-findings')!.replaceChildren();
  }

  async preview() {
    this.clear();
    const plan = await planSwitch(this.format.value as Format);
    // Another format was chosen meanwhile.
    if (!plan || plan.format !== this.format.value) return;
    this.plan = plan;
    this.apply.hidden = plan.edits.length === 0;
    const decide = plan.findings.filter((f) => f.severity !== 'info').length;
    this.say(
      !plan.edits.length
        ? 'Nothing to switch.'
        : decide
          ? `Ready to switch. ${decide} ${decide === 1 ? 'thing needs' : 'things need'} you afterwards.`
          : 'Ready to switch. Nothing is left for you to decide.'
    );
    this.querySelector('.templates-findings')!.replaceChildren(
      ...plan.findings.map((f) => this.finding(f))
    );
  }

  clone(selector: string): HTMLElement {
    const from = this.querySelector<HTMLTemplateElement>(selector)!;
    return (from.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLElement;
  }

  item(t: Template): HTMLElement {
    const li = this.clone('.templates-item-template');
    li.querySelector('.templates-name')!.textContent = t.name;
    li.querySelector('.templates-description')!.textContent = t.styleFile
      ? `${t.description} Needs ${t.styleFile} from the venue to compile.`
      : t.description;
    const use = li.querySelector('button')!;
    use.setAttribute('aria-label', `Use ${t.name}`);
    use.addEventListener('click', () => {
      this.dialog.close();
      void startFrom(t);
    });
    return li;
  }

  finding(f: Finding): HTMLElement {
    const li = this.clone('.templates-finding-template');
    li.dataset.severity = f.severity;
    li.querySelector('.templates-kind')!.textContent = KINDS[f.severity];
    li.querySelector('.templates-message')!.textContent = f.message;
    return li;
  }
}

if (!customElements.get(TemplateDialogComponent.tagName)) {
  customElements.define(
    TemplateDialogComponent.tagName,
    TemplateDialogComponent
  );
}
