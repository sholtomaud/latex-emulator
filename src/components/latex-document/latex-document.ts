import { BaseComponent } from '../../core/base-component.ts';
import { PreviewFrame } from '../../render/preview-frame.ts';
import type { PreviewPrintJob } from '../../render/preview-frame.ts';
import type { PreviewImageInfo } from '../../images/header.ts';
import type { Diagnostic } from '../../latex/diagnostics.ts';
import { EmbedImages } from '../../embed/embed-images.ts';
import { debounce } from '../../util/debounce.ts';
import { upgradeProperties } from '../../embed/upgrade-properties.ts';
import template from './latex-document.html?raw';
import style from './latex-document.css?raw';

const RENDER_DEBOUNCE_MS = 150;

/** `latex-rendered`'s detail: what the preview now shows. */
export interface LatexRenderedDetail {
  source: string;
  /** Parse, structure and render findings (references, citations…). */
  diagnostics: Diagnostic[];
  /** Render findings only: what the language worker doesn't report. */
  renderDiagnostics: Diagnostic[];
  title: string;
}

/**
 * The embeddable document (ADR 0032): the emulator's preview in its
 * isolated, printable iframe, with its files set by the host page rather
 * than the app's stores. Set `source`, `bibFiles` and `images`; call
 * `print()`. Fires `latex-rendered` after each render.
 */
export class LatexDocumentComponent extends BaseComponent {
  static tagName = 'latex-document';
  preview: PreviewFrame | null = null;
  #source = '';
  #bibFiles: Record<string, string> = {};
  #images: Record<string, Blob> = {};
  #imageInputs: Record<string, { url: string; info: PreviewImageInfo }> = {};
  #embedImages = new EmbedImages();
  #started: Promise<void> | null = null;
  #renderLater = debounce(() => this.preview?.render(), RENDER_DEBOUNCE_MS);

  constructor() {
    super(template, style);
  }

  get source(): string {
    return this.#source;
  }
  set source(value: string) {
    if (value === this.#source) return;
    this.#source = value;
    this.#renderLater();
  }

  /** .bib sources by name without `.bib`, as \bibliography{name} names them. */
  get bibFiles(): Record<string, string> {
    return this.#bibFiles;
  }
  set bibFiles(value: Record<string, string>) {
    this.#bibFiles = value;
    this.#renderLater();
  }

  /** PNG, JPEG or PDF figures by the name \includegraphics uses. */
  get images(): Record<string, Blob> {
    return this.#images;
  }
  set images(value: Record<string, Blob>) {
    this.#images = value;
    void this.#embedImages.update(value).then((inputs) => {
      if (this.#images !== value) return;
      this.#imageInputs = inputs;
      this.#renderLater();
    });
  }

  init() {
    upgradeProperties(this, ['source', 'bibFiles', 'images']);
    this.preview = new PreviewFrame(
      this.querySelector('iframe')!,
      () => ({
        source: this.#source,
        bibFiles: this.#bibFiles,
        images: this.#imageInputs,
      }),
      (source, result) =>
        this.dispatchEvent(
          new CustomEvent<LatexRenderedDetail>('latex-rendered', {
            bubbles: true,
            detail: {
              source,
              diagnostics: result.diagnostics,
              renderDiagnostics: result.renderDiagnostics,
              title: result.title || 'document',
            },
          })
        )
    );
    this.#started = this.preview.start();
  }

  /** Resolves once the preview shows the current source. */
  async ready(): Promise<void> {
    await this.#started;
    this.preview?.render();
  }

  /** Print the document (the browser's Save as PDF), as the preview shows it. */
  async print(job: PreviewPrintJob = {}): Promise<void> {
    await this.ready();
    await this.preview?.print(job);
  }
}

if (!customElements.get(LatexDocumentComponent.tagName)) {
  customElements.define(LatexDocumentComponent.tagName, LatexDocumentComponent);
}
