import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import type { DocumentState } from '../../store/document-store.ts';
import { printRequests } from '../../store/print-requests.ts';
import type { PrintJob } from '../../store/print-requests.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import { renderDocument } from '../../render/render-document.ts';
import { toDom } from '../../render/to-dom.ts';
import {
  fontFaceCss,
  firstPageFooterCss,
  geometryCss,
  preprintCss,
  PREPRINT_FONTS,
} from '../../render/document-css.ts';
import type { ArticleGeometry } from '../../latex/classes/article.ts';
import { FONT_URLS } from '../../render/fonts.ts';
import { fitScale } from '../../render/fit-scale.ts';
import { debounce } from '../../util/debounce.ts';
import { bibStore } from '../../store/bib-store.ts';
import { loadBstStyles } from '../../render/bst-styles.ts';
import { loadLstLanguages, usesListings } from '../../render/lst-languages.ts';
import type { LstLanguage } from '../../latex/listings/language-types.ts';
import { imageStore } from '../../store/image-store.ts';
import { ImageUrls } from '../../render/image-urls.ts';
import documentCss from '../../styles/document/base.css?raw';
import template from './latex-preview.html?raw';
import style from './latex-preview.css?raw';

const PREVIEW_DEBOUNCE_MS = 150;
/** Space kept around the page in the preview, in CSS px. */
const PAGE_GUTTER_PX = 24;

/**
 * Renders the document into a same-origin <iframe> holding only the document
 * and its own stylesheets (no app chrome, no Tailwind). Printing that iframe
 * produces the PDF (AGENTS.md §4, decision 4).
 */
export class LatexPreviewComponent extends BaseComponent {
  static tagName = 'latex-preview';
  frame!: HTMLIFrameElement;
  page: HTMLElement | null = null;
  geometryStyle: HTMLStyleElement | null = null;
  preprintStyle: HTMLStyleElement | null = null;
  geometry: ArticleGeometry | null = null;
  title = 'document';
  /** The .bst styles, once their chunk has loaded. */
  bstStyles: Record<string, string> | null = null;
  lstLanguages: Record<string, LstLanguage> | null = null;
  imageUrls = new ImageUrls();

  constructor() {
    super(template, style);
  }

  init() {
    this.frame = this.querySelector('iframe')!;
    // The srcdoc document (standards mode) replaces the initial about:blank
    // asynchronously: build the preview once it has loaded.
    const doc = this.frame.contentDocument;
    if (doc?.compatMode === 'CSS1Compat' && doc.readyState === 'complete')
      this.ready();
    else
      this.frame.addEventListener('load', () => this.ready(), { once: true });
  }

  ready() {
    this.setUpFrameDocument();
    this.render(documentStore.getState().source);

    // Layout changes are deferred a frame so observers never re-trigger
    // themselves within one frame ("ResizeObserver loop" errors).
    new ResizeObserver(() =>
      requestAnimationFrame(() => this.fitToPane())
    ).observe(this.frame);
    new ResizeObserver(() =>
      requestAnimationFrame(() => this.trackPageHeight())
    ).observe(this.page!);

    const renderLater = debounce(
      (source: string) => this.render(source),
      PREVIEW_DEBOUNCE_MS
    );
    documentStore.addEventListener('change', ((e: CustomEvent<DocumentState>) =>
      renderLater(e.detail.source)) as EventListener);
    // A changed references library changes citations and the bibliography.
    let files = bibStore.getState().sources;
    bibStore.addEventListener('change', () => {
      if (bibStore.getState().sources === files) return;
      files = bibStore.getState().sources;
      renderLater(documentStore.getState().source);
    });
    // Added, renamed or deleted images change \\includegraphics.
    let images = imageStore.getState().files;
    imageStore.addEventListener('change', () => {
      if (imageStore.getState().files === images) return;
      images = imageStore.getState().files;
      renderLater(documentStore.getState().source);
    });
    void this.ensureStyles().then(() =>
      this.render(documentStore.getState().source)
    );
    printRequests.addEventListener(
      'print',
      (e) => void this.print((e as CustomEvent<PrintJob>).detail)
    );
  }

  /** Build the iframe's document skeleton with DOM APIs (never innerHTML). */
  setUpFrameDocument() {
    const doc = this.frame.contentDocument;
    if (!doc) return;

    doc.documentElement.lang = 'en';
    const charset = doc.createElement('meta');
    charset.setAttribute('charset', 'utf-8');
    const fonts = doc.createElement('style');
    fonts.textContent = fontFaceCss(FONT_URLS);
    this.geometryStyle = doc.createElement('style');
    const base = doc.createElement('style');
    base.textContent = documentCss;
    // Filled only while printing a preprint.
    this.preprintStyle = doc.createElement('style');
    this.preprintStyle.dataset.preprint = '';
    doc.head.replaceChildren(
      charset,
      fonts,
      this.geometryStyle,
      base,
      this.preprintStyle
    );

    this.page = doc.createElement('div');
    this.page.className = 'latex-page';
    doc.body.replaceChildren(this.page);

    // Cmd/Ctrl+P while the preview has focus prints the document too.
    this.frame.contentWindow?.addEventListener('keydown', (e) => {
      if (isPrintShortcut(e)) {
        e.preventDefault();
        void this.print();
      }
    });
  }

  /**
   * Scale the screen preview so the whole page width is visible. The page is
   * still laid out at full size (a transform, not `zoom`), so its line breaks
   * are the PDF's. Print resets the transform in the document CSS.
   */
  fitToPane() {
    if (!this.page) return;
    const root = this.page.ownerDocument.documentElement;
    // offsetWidth ignores transforms: it is the full-size page width.
    const scale = fitScale(
      this.frame.clientWidth,
      this.page.offsetWidth,
      PAGE_GUTTER_PX
    );
    root.style.setProperty('--preview-zoom', String(scale));
  }

  /** The scaled page's layout height, so the margin can give back the space. */
  trackPageHeight() {
    if (!this.page) return;
    this.page.ownerDocument.documentElement.style.setProperty(
      '--page-height',
      `${this.page.offsetHeight}px`
    );
  }

  async ensureStyles() {
    this.bstStyles ??= await loadBstStyles();
  }

  render(source: string) {
    if (!this.page) return;
    // Until the styles arrive, a document with a bibliography waits rather
    // than flashing "unknown style" warnings; the load re-renders it.
    if (!this.bstStyles && /\\bibliography\b/.test(source)) return;
    // Listings' language data is its own chunk: load it, then render.
    if (!this.lstLanguages && usesListings(source)) {
      void loadLstLanguages().then((languages) => {
        this.lstLanguages = languages;
        this.render(documentStore.getState().source);
      });
      return;
    }
    const result = renderDocument(source, {
      bibFiles: bibStore.getState().sources,
      bstStyles: this.bstStyles ?? {},
      images: this.imageUrls.update(imageStore.getState()),
      lstLanguages: this.lstLanguages ?? {},
    });
    this.geometry = result.geometry;
    const css =
      geometryCss(result.geometry) +
      (result.firstPageFooter
        ? `\n${firstPageFooterCss(result.firstPageFooter, result.geometry)}`
        : '');
    if (this.geometryStyle && this.geometryStyle.textContent !== css) {
      this.geometryStyle.textContent = css;
      queueMicrotask(() => this.fitToPane());
    }
    this.title = result.title || 'document';
    // The language worker reports the parse and structure findings
    // (ADR 0026); without it, the preview reports them all.
    diagnosticsStore.setState({
      source,
      diagnostics: diagnosticsStore.getState().language
        ? result.renderDiagnostics
        : result.diagnostics,
    });
    this.page.replaceChildren(toDom(result.tree, this.page.ownerDocument));
  }

  /**
   * Print only the document; Chromium names the PDF after the iframe's title.
   * A job can print another source (a saved version) with a preprint stamp;
   * the preview is restored afterwards.
   */
  async print(job: PrintJob = {}) {
    const win = this.frame.contentWindow;
    const doc = this.frame.contentDocument;
    if (!win || !doc) return;
    await this.ensureStyles();
    if (usesListings(job.source ?? documentStore.getState().source))
      this.lstLanguages ??= await loadLstLanguages();
    const other = job.source !== undefined;
    if (other) this.render(job.source!);
    if (job.stamp && this.geometry && this.preprintStyle)
      this.preprintStyle.textContent = preprintCss(job.stamp, this.geometry);
    doc.title = job.title ?? this.title;
    if (job.stamp)
      await Promise.all(
        PREPRINT_FONTS.map((f) => doc.fonts.load(f).catch(() => []))
      );
    await doc.fonts.ready;
    // Every figure decoded, so none prints blank.
    await Promise.all(
      [...doc.images].map((img) => img.decode().catch(() => undefined))
    );
    win.focus();
    try {
      win.print(); // blocks until the print dialog closes
    } finally {
      if (this.preprintStyle) this.preprintStyle.textContent = '';
      if (other) this.render(documentStore.getState().source);
    }
  }
}

export function isPrintShortcut(e: KeyboardEvent): boolean {
  return (
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.shiftKey &&
    e.key.toLowerCase() === 'p'
  );
}

if (!customElements.get(LatexPreviewComponent.tagName)) {
  customElements.define(LatexPreviewComponent.tagName, LatexPreviewComponent);
}
