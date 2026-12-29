import { BaseComponent } from '../../core/base-component.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { counts, summary } from '../../submission/finding.ts';
import type { Finding } from '../../submission/finding.ts';
import { allPacks } from '../../submission/packs/index.ts';
import {
  applyFix,
  chooseVenue,
  chosenVenue,
  downloadPackage,
  draftCoverLetter,
  makeAnonymousCopy,
  submissionReport,
} from '../../submission/submission-service.ts';
import type { SubmissionReport } from '../../submission/submission-service.ts';
import template from './arxiv-dialog.html?raw';
import style from './arxiv-dialog.css?raw';

const KINDS = { error: 'Fix', warning: 'Check', info: 'Note' } as const;

/**
 * The pre-flight report for arXiv (ADR 0037) or the venue chosen
 * (ADR 0047): what to fix before submitting, what the package holds, and
 * the button that saves it.
 */
export class ArxivDialogComponent extends BaseComponent {
  static tagName = 'arxiv-dialog';
  dialog!: HTMLDialogElement;
  venue!: HTMLSelectElement;
  report: SubmissionReport | null = null;
  /** Counts checks asked for, so a slow one can't replace a later one. */
  asked = 0;

  constructor() {
    super(template, style);
  }

  init() {
    this.dialog = this.querySelector('dialog')!;
    this.venue = this.querySelector('.arxiv-venue')!;
    this.venue.addEventListener('change', () => {
      chooseVenue(this.venue.value);
      void this.check();
    });
    this.querySelector('.arxiv-close')!.addEventListener('click', () =>
      this.dialog.close()
    );
    this.querySelector('.arxiv-download')!.addEventListener('click', () => {
      if (this.report) void downloadPackage(this.report.package);
      this.dialog.close();
    });
    this.querySelector('.arxiv-letter')!.addEventListener('click', () => {
      const pack = this.report?.pack;
      this.dialog.close();
      if (pack) void draftCoverLetter(pack);
    });
    this.querySelector('.arxiv-anonymous')!.addEventListener('click', () => {
      this.dialog.close();
      void makeAnonymousCopy();
    });
  }

  /** The packs, under a heading for each kind. */
  groups(): HTMLOptGroupElement[] {
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const pack of allPacks()) {
      let group = groups.get(pack.group);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = pack.group;
        groups.set(pack.group, group);
      }
      const option = document.createElement('option');
      option.value = pack.id;
      option.textContent = pack.name;
      group.append(option);
    }
    return [...groups.values()];
  }

  /** Check the open document and show the report. */
  async open() {
    // Extensions bring packs, and can be switched off (ADR 0069).
    this.venue.querySelectorAll('optgroup').forEach((group) => group.remove());
    this.venue.append(...this.groups());
    this.venue.value = chosenVenue();
    if (!(await this.check()) || this.dialog.open) return;
    this.dialog.showModal();
  }

  /** Check against the venue chosen; false when there is nothing to show. */
  async check(): Promise<boolean> {
    const asked = ++this.asked;
    this.dialog.setAttribute('aria-busy', 'true');
    const started = performance.now();
    const report = await submissionReport(this.venue.value);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    if (asked !== this.asked) return false;
    this.dialog.removeAttribute('aria-busy');
    this.report = report;
    if (report) {
      this.show(report);
      this.querySelector('.arxiv-counts')!.textContent =
        `${counts(report.findings)}. Checked in ${seconds} s.`;
    }
    return !!report;
  }

  show({ findings, package: files, pack }: SubmissionReport) {
    this.querySelector('.arxiv-title')!.textContent =
      `${pack?.name ?? 'arXiv'} package`;
    this.querySelector('.arxiv-summary')!.textContent = summary(
      findings,
      pack?.name
    );
    const upload = this.querySelector<HTMLElement>('.arxiv-upload')!;
    upload.hidden = !pack;
    upload.textContent = pack?.upload ?? '';
    this.querySelector('.arxiv-findings')!.replaceChildren(
      ...findings.map((f) => this.item(f))
    );
    this.querySelector('.arxiv-files')!.replaceChildren(
      ...files.files.map(({ path }) => {
        const li = document.createElement('li');
        li.textContent = path;
        return li;
      })
    );
    const unused = this.querySelector<HTMLElement>('.arxiv-unused')!;
    unused.hidden = files.unusedImages.length === 0;
    unused.textContent = `Left out, because the document doesn’t use them: ${files.unusedImages.join(', ')}.`;
    this.querySelector<HTMLElement>('.arxiv-note-arxiv')!.hidden = !!pack;
    const note = this.querySelector<HTMLElement>('.arxiv-note-venue')!;
    note.hidden = !pack?.url;
    if (pack?.url) {
      note.querySelector('a')!.href = pack.url;
      note.querySelector('.arxiv-read')!.textContent = pack.read ?? '';
    }
    this.querySelector<HTMLElement>('.arxiv-letter')!.hidden =
      !pack?.coverLetter;
    this.querySelector<HTMLElement>('.arxiv-anonymous')!.hidden =
      !findings.some((f) => /^anonymous\/(authors|ack)/.test(f.code));
    this.querySelector('.arxiv-download')!.textContent = findings.some(
      (f) => f.severity === 'error'
    )
      ? 'Download anyway'
      : 'Download package';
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
    const { range, fix } = f;
    if (!range) show.remove();
    else
      show.addEventListener('click', () => {
        // Closing gives focus back to the Download button; then the editor
        // takes it.
        this.dialog.close();
        requestReveal(range);
      });
    const add = li.querySelector<HTMLButtonElement>('.arxiv-fix')!;
    if (!fix) add.remove();
    else {
      add.textContent = fix.title;
      add.addEventListener('click', () => {
        // The other findings' places have moved: check again.
        if (applyFix(fix)) void this.check();
        this.venue.focus();
      });
    }
    return li;
  }
}

if (!customElements.get(ArxivDialogComponent.tagName)) {
  customElements.define(ArxivDialogComponent.tagName, ArxivDialogComponent);
}
