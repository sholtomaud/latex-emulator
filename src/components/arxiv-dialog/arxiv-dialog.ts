import { BaseComponent } from '../../core/base-component.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { summary } from '../../submission/preflight.ts';
import type { Finding } from '../../submission/preflight.ts';
import {
  arxivReport,
  downloadPackage,
} from '../../submission/submission-service.ts';
import type { ArxivReport } from '../../submission/submission-service.ts';
import template from './arxiv-dialog.html?raw';
import style from './arxiv-dialog.css?raw';

const KINDS = { error: 'Fix', warning: 'Check', info: 'Note' } as const;

/**
 * The arXiv pre-flight report (ADR 0037): what to fix before submitting,
 * what the package holds, and the button that saves it.
 */
export class ArxivDialogComponent extends BaseComponent {
  static tagName = 'arxiv-dialog';
  dialog!: HTMLDialogElement;
  report: ArxivReport | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.dialog = this.querySelector('dialog')!;
    this.querySelector('.arxiv-close')!.addEventListener('click', () =>
      this.dialog.close()
    );
    this.querySelector('.arxiv-download')!.addEventListener('click', () => {
      if (this.report) void downloadPackage(this.report.package);
      this.dialog.close();
    });
  }

  /** Check the open document and show the report. */
  async open() {
    this.report = await arxivReport();
    if (!this.report || this.dialog.open) return;
    const { findings, package: pack } = this.report;
    this.querySelector('.arxiv-summary')!.textContent = summary(findings);
    this.querySelector('.arxiv-findings')!.replaceChildren(
      ...findings.map((f) => this.item(f))
    );
    this.querySelector('.arxiv-files')!.replaceChildren(
      ...pack.files.map(({ path }) => {
        const li = document.createElement('li');
        li.textContent = path;
        return li;
      })
    );
    const unused = this.querySelector<HTMLElement>('.arxiv-unused')!;
    unused.hidden = pack.unusedImages.length === 0;
    unused.textContent = `Left out, because the document doesn’t use them: ${pack.unusedImages.join(', ')}.`;
    this.querySelector('.arxiv-download')!.textContent = findings.some(
      (f) => f.severity === 'error'
    )
      ? 'Download anyway'
      : 'Download package';
    this.dialog.showModal();
  }

  item(f: Finding): HTMLElement {
    const from = this.querySelector<HTMLTemplateElement>(
      '.arxiv-finding-template'
    )!;
    const li = (from.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLElement;
    li.dataset.severity = f.severity;
    li.querySelector('.arxiv-kind')!.textContent = KINDS[f.severity];
    li.querySelector('.arxiv-message')!.textContent = f.message;
    const show = li.querySelector<HTMLButtonElement>('.arxiv-show')!;
    const { range } = f;
    if (!range) show.remove();
    else
      show.addEventListener('click', () => {
        // Closing gives focus back to the Download button; then the editor
        // takes it.
        this.dialog.close();
        requestReveal(range);
      });
    return li;
  }
}

if (!customElements.get(ArxivDialogComponent.tagName)) {
  customElements.define(ArxivDialogComponent.tagName, ArxivDialogComponent);
}
