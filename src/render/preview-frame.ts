import { renderDocument } from './render-document.ts';
import type { RenderResult } from './render-document.ts';
import { toDom } from './to-dom.ts';
import {
  fontFaceCss,
  firstPageFooterCss,
  geometryCss,
  preprintCss,
  printedPage,
  PREPRINT_FONTS,
} from './document-css.ts';
import type { ArticleGeometry } from '../latex/classes/article.ts';
import type { PreviewImageInfo } from '../images/header.ts';
import type { LstLanguage } from '../latex/listings/language-types.ts';
import type { PreprintStamp } from '../workspace/workspace.ts';
import { pageTextCss } from './page-text.ts';
import { PageMarks } from './page-marks.ts';
import type { PageMark } from './page-marks.ts';
import { FONT_URLS } from './fonts.ts';
import { titleGapBp } from './title-gap.ts';
import {
  readableZoom,
  stepZoom,
  wheelZoom,
  zoomKey,
  zoomScale,
} from './zoom.ts';
import type { Zoom } from './zoom.ts';
import { loadBstStyles } from './bst-styles.ts';
import { loadLstLanguages, usesListings } from './lst-languages.ts';
import { describe } from '../accessible/semantics.ts';
import acmCss from '../styles/document/acm.css?raw';
import apaCss from '../styles/document/apa.css?raw';
import venuesCss from '../styles/document/venues.css?raw';
import baseCss from '../styles/document/base.css?raw';
import ieeeCss from '../styles/document/ieee.css?raw';
import llncsCss from '../styles/document/llncs.css?raw';
import reportCss from '../styles/document/report.css?raw';
import revtexCss from '../styles/document/revtex.css?raw';

const documentCss = [
  baseCss,
  reportCss,
  llncsCss,
  ieeeCss,
  acmCss,
  revtexCss,
  apaCss,
  venuesCss,
].join('\n');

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
  /** An earlier source: mark what changed since it (ADR 0044). */
  compare?: string;
  /** PDF file name (Chromium uses the document title). */
  title?: string;
  /** Preprint footer stamp. */
  stamp?: PreprintStamp;
}

/**
 * The document preview in a same-origin <iframe> holding only the
 * document and its own stylesheets (no app chrome, no Tailwind). Printing
 * that iframe produces the PDF (AGENTS.md §4, decision 4). It reads its
 * inputs from the host on each render and reports each result. Fires
 * `zoom` when `zoom` or the `scale` it gives changes, `layout` when the
 * page's height does, and `rendered` when the page is drawn again.
 */
export class PreviewFrame extends EventTarget {
  frame: HTMLIFrameElement;
  page: HTMLElement | null = null;
  geometryStyle: HTMLStyleElement | null = null;
  preprintStyle: HTMLStyleElement | null = null;
  geometry: ArticleGeometry | null = null;
  private titleGap: RenderResult['titleGap'];
  title = 'document';
  /** The zoom chosen, and the scale it gives the page in this pane. */
  zoom: Zoom = 'auto';
  scale = 1;
  /** Automatic zoom keeps the text readable in a narrow pane (#305). */
  readable = false;
  private desk: string | null = null;
  /** The .bst styles, once their chunk has loaded. */
  bstStyles: Record<string, string> | null = null;
  lstLanguages: Record<string, LstLanguage> | null = null;
  /** An image was double-clicked: its name (embedding hosts, #123). */
  onFigureOpen: ((name: string) => void) | null = null;
  /** Marks on the page: comments and tracked changes (ADR 0043). */
  marks = new PageMarks();
  private marking = false;
  /** The page is to know where its source is, marks or not (ADR 0093). */
  private locating = false;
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
    super();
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
      // The window the frame is in, which may not be this one (#306).
      const view = this.frame.ownerDocument.defaultView!;
      const observe = (el: Element, onResize: () => void) => {
        const observer = new view.ResizeObserver(() =>
          view.requestAnimationFrame(onResize)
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
    this.setDesk(this.desk);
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
      this.preprintStyle,
      this.marks.style(doc)
    );

    this.page = doc.createElement('div');
    this.page.className = 'latex-page';
    doc.body.replaceChildren(this.page);

    this.page.addEventListener('dblclick', (e) => {
      const img = (e.target as Element).closest('img.graphic');
      const name = img?.getAttribute('data-name');
      if (name) this.onFigureOpen?.(name);
    });

    // The PDF's tags have no MathML: there a formula is a figure that says
    // what it is (ADR 0046). On screen, screen readers read the MathML.
    const label = (on: boolean) => {
      for (const el of doc.querySelectorAll<HTMLElement>('[data-label]')) {
        if (on) {
          el.setAttribute('role', 'img');
          el.setAttribute('aria-label', el.dataset.label!);
        } else {
          el.removeAttribute('role');
          el.removeAttribute('aria-label');
        }
      }
    };
    this.frame.contentWindow?.addEventListener('beforeprint', () =>
      label(true)
    );
    this.frame.contentWindow?.addEventListener('afterprint', () =>
      label(false)
    );

    // Cmd/Ctrl+P while the preview has focus prints the document too.
    this.frame.contentWindow?.addEventListener('keydown', (e) => {
      if (isPrintShortcut(e)) {
        e.preventDefault();
        void this.print();
      }
      const zoom = zoomKey(e);
      if (!zoom) return;
      e.preventDefault(); // not the browser's own zoom
      if (zoom === 'reset') this.setZoom('auto');
      else this.stepZoom(zoom === 'in' ? 1 : -1);
    });
    // Ctrl+wheel, which is also how a trackpad pinch arrives.
    this.frame.contentWindow?.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.setZoom(wheelZoom(this.scale, e.deltaY), {
          x: e.clientX,
          y: e.clientY,
        });
      },
      { passive: false }
    );
  }

  /**
   * Mark these places of `source` on the page, or null for no marks. They
   * show once the page is `source`'s, and never print.
   */
  setMarks(source: string, marks: PageMark[] | null) {
    this.marks.set(source, marks ?? []);
    const was = this.marking;
    this.marking = marks !== null;
    if (!this.page) return;
    // The page knows its sources only when it was drawn to be marked.
    if (this.marking && !was && !this.locating) this.render();
    else this.marks.show(this.page);
  }

  /** Have places() to ask, from now on. */
  locate(on: boolean) {
    const was = this.locating || this.marking;
    this.locating = on;
    if (on && !was && this.page) this.render();
  }

  /** Places of `source`, and how far down the page; null if it shows another. */
  places(source: string): { offset: number; top: number }[] | null {
    if (!(this.marking || this.locating)) return null;
    const down = this.frame.contentWindow?.scrollY ?? 0;
    return (
      this.marks
        .places(source)
        ?.map(({ offset, top }) => ({ offset, top: top + down })) ?? null
    );
  }

  /** Zoom to the next level up (1) or down (-1). */
  stepZoom(direction: 1 | -1) {
    this.setZoom(stepZoom(this.scale, direction));
  }

  /**
   * Change the zoom, keeping the point of the page at `at` (in the frame's
   * window) where it is: the pointer, or else the middle of the pane. At
   * the top of the document, the top stays.
   */
  setZoom(zoom: Zoom, at?: { x: number; y: number }) {
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    const win = this.frame.contentWindow;
    if (!this.page || !win) {
      this.dispatchEvent(new Event('zoom'));
      return;
    }
    const x = at?.x ?? this.frame.clientWidth / 2;
    const y = at?.y ?? (win.scrollY > 0 ? this.frame.clientHeight / 2 : 0);
    const before = this.page.getBoundingClientRect();
    const old = this.scale;
    this.fitToPane();
    const after = this.page.getBoundingClientRect();
    const grown = this.scale / old;
    win.scrollBy({
      // Text width has put the text in view already.
      left: zoom === 'text' ? 0 : after.left + (x - before.left) * grown - x,
      top: after.top + (y - before.top) * grown - y,
      behavior: 'instant',
    });
    this.dispatchEvent(new Event('zoom'));
  }

  /** The colour around the page on screen, or null for the app's own. */
  setDesk(color: string | null) {
    this.desk = color;
    for (const el of [this.frame, this.frame.contentDocument?.documentElement])
      if (color) el?.style.setProperty('--desk', color);
      else el?.style.removeProperty('--desk');
  }

  /**
   * Scale the screen preview as the zoom says; by default, so the whole page
   * width is visible. The page is still laid out at full size (a transform,
   * not `zoom`), so its line breaks are the PDF's. Print resets the transform in the document CSS.
   */
  fitToPane() {
    if (!this.page) return;
    const root = this.page.ownerDocument.documentElement;
    // The sheet's padding is the page's margins (base.css).
    const sheet = getComputedStyle(this.page);
    const textLeft = parseFloat(sheet.paddingLeft);
    const textWidth =
      this.page.offsetWidth - textLeft - parseFloat(sheet.paddingRight);
    // offsetWidth ignores transforms: it is the full-size page width.
    const sizes = [
      this.frame.clientWidth,
      this.page.offsetWidth,
      PAGE_GUTTER_PX,
      textWidth,
    ] as const;
    const { zoom, scale } =
      this.readable && this.zoom === 'auto'
        ? readableZoom(...sizes)
        : { zoom: this.zoom, scale: zoomScale(this.zoom, ...sizes) };
    root.style.setProperty('--preview-zoom', String(scale));
    // These can be wider than the pane, and then the page scrolls.
    root.toggleAttribute(
      'data-zoomed',
      zoom === 'text' || typeof zoom === 'number'
    );
    // Text width: the left margin is scrolled out of view.
    if (zoom === 'text') {
      const win = this.frame.contentWindow!;
      const { left } = this.page.getBoundingClientRect();
      win.scrollBy({
        left: left + textLeft * scale - PAGE_GUTTER_PX,
        behavior: 'instant',
      });
    }
    if (scale === this.scale) return;
    this.scale = scale;
    this.dispatchEvent(new Event('zoom'));
  }

  /**
   * IEEEtran's \IEEEquantizevspace: the space under the title depends on how
   * tall the title is, which only the laid-out page says (ADR 0076).
   */
  private fitTitle() {
    const title = this.page?.querySelector('header.maketitle');
    if (!title || !this.titleGap || !this.geometry) return;
    // Computed lengths ignore the zoom.
    const style = getComputedStyle(title);
    const height = parseFloat(style.height) + parseFloat(style.paddingBottom);
    title.ownerDocument.documentElement.style.setProperty(
      '--title-gap',
      `${titleGapBp((height * 72) / 96, this.titleGap, this.geometry.baselineskip)}pt`
    );
  }

  /** The scaled page's layout height, so the margin can give back the space. */
  trackPageHeight() {
    if (!this.page) return;
    this.fitTitle();
    this.page.ownerDocument.documentElement.style.setProperty(
      '--page-height',
      `${this.page.offsetHeight}px`
    );
    this.dispatchEvent(new Event('layout'));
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
    const result = this.document(src, this.marking || this.locating);
    this.geometry = result.geometry;
    this.titleGap = result.titleGap;
    const page = printedPage(result.geometry);
    const css =
      geometryCss(result.geometry) +
      (result.firstPageFooter
        ? `\n${firstPageFooterCss(result.firstPageFooter, page)}`
        : '') +
      (result.pageText ? `\n${pageTextCss(result.pageText, page)}` : '');
    if (this.geometryStyle && this.geometryStyle.textContent !== css) {
      this.geometryStyle.textContent = css;
      queueMicrotask(() => this.fitToPane());
    }
    this.title = result.title || 'document';
    this.marks.start(src);
    this.page.replaceChildren(
      toDom(describe(result.tree), this.page.ownerDocument, this.marks.drawn)
    );
    if (this.marking) this.marks.show(this.page);
    this.onRendered(src, result);
    this.dispatchEvent(new Event('rendered'));
  }

  private document(source: string, sources: boolean): RenderResult {
    const { bibFiles, images } = this.inputs();
    return renderDocument(source, {
      bibFiles,
      bstStyles: this.bstStyles ?? {},
      images,
      lstLanguages: this.lstLanguages ?? {},
      sources,
    });
  }

  /** Mark on the page what changed from `earlier` to `source` (ADR 0044). */
  private async markUp(earlier: string, source: string) {
    const { diffTrees } = await import('../revision/tree-diff.ts');
    const side = (text: string) => ({
      source: text,
      tree: this.document(text, true).tree,
    });
    this.page?.replaceChildren(
      toDom(
        describe(diffTrees(side(earlier), side(source))),
        this.page.ownerDocument
      )
    );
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
    if (job.compare !== undefined) {
      await this.loadFor(job.compare);
      await this.markUp(job.compare, job.source ?? this.inputs().source);
    }
    if (job.stamp && this.geometry && this.preprintStyle)
      this.preprintStyle.textContent = preprintCss(
        job.stamp,
        printedPage(this.geometry)
      );
    doc.title = job.title ?? this.title;
    if (job.stamp)
      await Promise.all(
        PREPRINT_FONTS.map((f) => doc.fonts.load(f).catch(() => []))
      );
    await doc.fonts.ready;
    this.fitTitle();
    // Every figure decoded, so none prints blank.
    await Promise.all(
      [...doc.images].map((img) => img.decode().catch(() => undefined))
    );
    win.focus();
    try {
      win.print(); // blocks until the print dialog closes
    } finally {
      if (this.preprintStyle) this.preprintStyle.textContent = '';
      if (other || job.compare !== undefined) this.render();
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
