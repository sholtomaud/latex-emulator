import { renderDocument } from './render-document.ts';
import type { RenderResult } from './render-document.ts';
import { toDom } from './to-dom.ts';
import {
  fontFaceCss,
  firstPageFooterCss,
  geometryCss,
  preprintCss,
  PREPRINT_FONTS,
} from './document-css.ts';
import type { ArticleGeometry } from '../latex/classes/article.ts';
import type { PreviewImageInfo } from '../images/header.ts';
import type { LstLanguage } from '../latex/listings/language-types.ts';
import type { PreprintStamp } from '../workspace/workspace.ts';
import { FONT_URLS } from './fonts.ts';
import { fitScale } from './fit-scale.ts';
import { loadBstStyles } from './bst-styles.ts';
import { loadLstLanguages, usesListings } from './lst-languages.ts';
import documentCss from '../styles/document/base.css?raw';

/** Space kept around the page in the preview, in CSS px. */
const PAGE_GUTTER_PX = 24;

/**
 * What a host gives the preview to render (ADR 0032): the document's
 * source, its references library and its images. The app's stores are one
 * host; an embedding page (the studio's Write pane) is another.
 */
export interface PreviewInputs {
  source: string;
  /** .bib sources by file name, read by \bibliography. */
  bibFiles: Record<string, string>;
  /** Images by name, with a blob: URL the host made for each. */
  images: Record<string, { url: string; info: PreviewImageInfo }>;
}

/** What to print. Empty: the current document, as is. */
export interface PreviewPrintJob {
  /** Print this source instead of the current one (e.g. a saved version). */
  source?: string;
  /** PDF file name (Chromium uses the document title). */
  title?: string;
  /** Preprint footer stamp. */
  stamp?: PreprintStamp;
}

/**
 * The document preview in a same-origin <iframe> holding only the
 * document and its own stylesheets (no app chrome, no Tailwind). Printing
 * that iframe produces the PDF (AGENTS.md §4, decision 4). It reads its
 * inputs from the host on each render and reports each result.
 */
export class PreviewFrame {
  frame: HTMLIFrameElement;
  page: HTMLElement | null = null;
  geometryStyle: HTMLStyleElement | null = null;
  preprintStyle: HTMLStyleElement | null = null;
  geometry: ArticleGeometry | null = null;
  title = 'document';
  /** The .bst styles, once their chunk has loaded. */
  bstStyles: Record<string, string> | null = null;
  lstLanguages: Record<string, LstLanguage> | null = null;
  /** An image was double-clicked: its name (embedding hosts, #123). */
  onFigureOpen: ((name: string) => void) | null = null;
  private inputs: () => PreviewInputs;
  private onRendered: (source: string, result: RenderResult) => void;
  /** Counts renders asked for, so a late chunk load can't redo an old one. */
  private asked = 0;
  /** Aborted by stop(): ends this start's listeners and observers. */
  private life = new AbortController();

  constructor(
    frame: HTMLIFrameElement,
    inputs: () => PreviewInputs,
    onRendered: (source: string, result: RenderResult) => void = () => {}
  ) {
    this.frame = frame;
    this.inputs = inputs;
    this.onRendered = onRendered;
  }

  /**
   * Resolves once the srcdoc document (standards mode) has replaced the
   * initial about:blank, which happens asynchronously, and the frame is
   * set up and showing the current inputs. Moving an iframe in the page
   * reloads it, so a host that is moved or put back starts it again.
   */
  start(): Promise<void> {
    this.stop();
    const { signal } = (this.life = new AbortController());
    return new Promise((resolve) => {
      // Stopped before it loaded: nobody should wait for it for ever.
      signal.addEventListener('abort', () => resolve(), { once: true });
      const observe = (el: Element, onResize: () => void) => {
        const observer = new ResizeObserver(() =>
          requestAnimationFrame(onResize)
        );
        observer.observe(el);
        signal.addEventListener('abort', () => observer.disconnect());
      };
      const go = () => {
        this.setUpFrameDocument();
        this.render();
        // Layout changes are deferred a frame so observers never re-trigger
        // themselves within one frame ("ResizeObserver loop" errors).
        observe(this.frame, () => this.fitToPane());
        observe(this.page!, () => this.trackPageHeight());
        void this.ensureStyles().then(() => this.render());
        resolve();
      };
      const doc = this.frame.contentDocument;
      if (doc?.compatMode === 'CSS1Compat' && doc.readyState === 'complete')
        go();
      else this.frame.addEventListener('load', go, { once: true, signal });
    });
  }

  /** Stop watching the frame; nothing renders until the next start(). */
  stop() {
    this.life.abort();
    this.page = null;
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

    this.page.addEventListener('dblclick', (e) => {
      const img = (e.target as Element).closest('img.graphic');
      const name = img?.getAttribute('alt');
      if (name) this.onFigureOpen?.(name);
    });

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

  /** Load what rendering `source` needs, so render() draws it at once. */
  async loadFor(source: string) {
    await this.ensureStyles();
    if (usesListings(source)) this.lstLanguages ??= await loadLstLanguages();
  }

  /** Render the host's current inputs, or `source` in their place. */
  render(source?: string) {
    const asked = ++this.asked;
    if (!this.page) return;
    const inputs = this.inputs();
    const src = source ?? inputs.source;
    // Until the styles arrive, a document with a bibliography waits rather
    // than flashing "unknown style" warnings; the load re-renders it.
    if (!this.bstStyles && /\\bibliography\b/.test(src)) return;
    // Listings' language data is its own chunk: load it, then render.
    if (!this.lstLanguages && usesListings(src)) {
      void loadLstLanguages().then((languages) => {
        this.lstLanguages = languages;
        // The text may have changed since, and been drawn already.
        if (asked === this.asked) this.render(source);
      });
      return;
    }
    const result = renderDocument(src, {
      bibFiles: inputs.bibFiles,
      bstStyles: this.bstStyles ?? {},
      images: inputs.images,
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
    this.page.replaceChildren(toDom(result.tree, this.page.ownerDocument));
    this.onRendered(src, result);
  }

  /**
   * Print only the document; Chromium names the PDF after the iframe's title.
   * A job can print another source (a saved version) with a preprint stamp;
   * the preview is restored afterwards.
   */
  async print(job: PreviewPrintJob = {}) {
    const win = this.frame.contentWindow;
    const doc = this.frame.contentDocument;
    if (!win || !doc) return;
    await this.loadFor(job.source ?? this.inputs().source);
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
      if (other) this.render();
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
