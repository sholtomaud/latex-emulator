import { BaseComponent } from '../../core/base-component.ts';
import { PreviewFrame } from '../../render/preview-frame.ts';
import type { PreviewImageInfo } from '../../images/header.ts';
import type {
  LatexDocumentElement,
  LatexFigureOpenDetail,
  LatexPrintJob,
  LatexRenderedDetail,
} from '../../embed/api.ts';
import { EmbedImages } from '../../embed/embed-images.ts';
import { projectFiles } from '../../embed/project-files.ts';
import { svgToPng } from '../../embed/svg-to-png.ts';
import { debounce } from '../../util/debounce.ts';
import { upgradeProperties } from '../../embed/upgrade-properties.ts';
import template from './latex-document.html?raw';
import style from './latex-document.css?raw';

const RENDER_DEBOUNCE_MS = 150;

/**
 * The embeddable document (ADR 0032): the emulator's preview in its
 * isolated, printable iframe, with its files set by the host page rather
 * than the app's stores. Set `source`, `bibFiles` and `images`; call
 * `print()`. Fires `latex-rendered` after each render, and
 * `latex-figure-open` when a figure is double-clicked.
 */
export class LatexDocumentComponent
  extends BaseComponent
  implements LatexDocumentElement
{
  static tagName = 'latex-document';
  preview: PreviewFrame | null = null;
  #source = '';
  #bibFiles: Record<string, string> = {};
  #images: Record<string, Blob> = {};
  #imageInputs: Record<string, { url: string; info: PreviewImageInfo }> = {};
  #embedImages = new EmbedImages();
  /** Settles once the images last set are ready to render. */
  #imagesRead: Promise<void> = Promise.resolve();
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

  /** PNG, JPEG, PDF or SVG figures by the name \includegraphics uses. */
  get images(): Record<string, Blob> {
    return this.#images;
  }
  set images(value: Record<string, Blob>) {
    this.#images = value;
    // Out of the page there is nothing to show, and URLs would leak.
    if (this.isConnected) this.#readImages();
  }

  #readImages() {
    const images = this.#images;
    this.#imagesRead = this.#embedImages.update(images).then(
      (inputs) => {
        if (this.#images !== images || !this.isConnected) return;
        this.#imageInputs = inputs;
        this.#renderLater();
      },
      (error) => console.warn('The images could not be read.', error)
    );
  }

  /** Put back or moved: the browser has reloaded the iframe, so set it up again. */
  connectedCallback() {
    const again = this.preview !== null;
    super.connectedCallback();
    if (again) this.#start();
  }

  disconnectedCallback() {
    // A move disconnects and reconnects at once: only a removal stops it.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.preview?.stop();
      this.#imageInputs = {};
      void this.#embedImages.update({}); // revokes the images' URLs
    });
  }

  #start() {
    this.#readImages();
    this.#started = this.preview!.start();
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
              figures: result.graphics.used,
              missingFigures: result.graphics.missing,
            },
          })
        )
    );
    this.preview.onFigureOpen = (name) =>
      this.dispatchEvent(
        new CustomEvent<LatexFigureOpenDetail>('latex-figure-open', {
          bubbles: true,
          detail: { name },
        })
      );
    this.#start();
  }

  /** Resolves once the preview shows the current source, .bib files and images. */
  async ready(): Promise<void> {
    await this.#started;
    // Set again while waiting: wait for those instead.
    let read: Promise<void>;
    do await (read = this.#imagesRead);
    while (read !== this.#imagesRead);
    await this.preview?.loadFor(this.#source);
    this.preview?.render();
  }

  /** Print the document (the browser's Save as PDF), as the preview shows it. */
  async print(job: LatexPrintJob = {}): Promise<void> {
    await this.ready();
    await this.preview?.print(job);
  }

  /** What pdflatex needs to compile this document, by file name. */
  projectFiles(): Promise<Record<string, Blob>> {
    return projectFiles(
      {
        source: this.#source,
        bibFiles: this.#bibFiles,
        images: this.#images,
      },
      svgToPng
    );
  }
}

if (!customElements.get(LatexDocumentComponent.tagName)) {
  customElements.define(LatexDocumentComponent.tagName, LatexDocumentComponent);
}
