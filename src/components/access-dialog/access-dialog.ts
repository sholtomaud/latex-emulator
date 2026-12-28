import { BaseComponent } from '../../core/base-component.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import type { AccessFinding } from '../../accessible/checks.ts';
import template from './access-dialog.html?raw';
import style from './access-dialog.css?raw';

const KINDS = { warning: 'Fix', info: 'Note' } as const;

/**
 * Accessibility (ADR 0046): what someone using a screen reader would miss in
 * the document, and the button that saves it as an accessible web page.
 */
export class AccessDialogComponent extends BaseComponent {
  static tagName = 'access-dialog';
  dialog!: HTMLDialogElement;
  save: (() => void) | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.dialog = this.querySelector('dialog')!;
    this.querySelector('.access-close')!.addEventListener('click', () =>
      this.dialog.close()
    );
    this.querySelector('.access-download')!.addEventListener('click', () => {
      this.save?.();
      this.dialog.close();
    });
  }

  /** Check the open document and show the report. */
  async open() {
    const { accessReport } =
      await import('../../accessible/accessible-service.ts');
    const { findings, download } = await accessReport();
    if (this.dialog.open) return;
    this.save = download;
    this.querySelector('.access-summary')!.textContent = findings.length
      ? `${findings.length} ${findings.length === 1 ? 'thing' : 'things'} to fix first.`
      : 'Nothing to fix was found.';
    this.querySelector('.access-findings')!.replaceChildren(
      ...findings.map((f) => this.item(f))
    );
    this.dialog.showModal();
  }

  item(f: AccessFinding): HTMLElement {
    const from = this.querySelector<HTMLTemplateElement>(
      '.access-finding-template'
    )!;
    const li = (from.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLElement;
    li.dataset.severity = f.severity;
    li.querySelector('.access-kind')!.textContent = KINDS[f.severity];
    li.querySelector('.access-message')!.textContent = f.message;
    const show = li.querySelector<HTMLButtonElement>('.access-show')!;
    const { range } = f;
    if (!range) show.remove();
    else
      show.addEventListener('click', () => {
        this.dialog.close();
        requestReveal(range);
      });
    return li;
  }
}

if (!customElements.get(AccessDialogComponent.tagName)) {
  customElements.define(AccessDialogComponent.tagName, AccessDialogComponent);
}
