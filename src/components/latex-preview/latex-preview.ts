import { BaseComponent } from '../../core/base-component.ts';
import { documentStore } from '../../store/document-store.ts';
import type { DocumentState } from '../../store/document-store.ts';
import { printRequests } from '../../store/print-requests.ts';
import type { PrintJob } from '../../store/print-requests.ts';
import { diagnosticsStore } from '../../store/diagnostics-store.ts';
import { PreviewFrame } from '../../render/preview-frame.ts';
import { parseZoom } from '../../render/zoom.ts';
import { readPref, writePref } from '../../util/browser-prefs.ts';
import { debounce } from '../../util/debounce.ts';
import { bibStore } from '../../store/bib-store.ts';
import { imageStore } from '../../store/image-store.ts';
import { hostFigures, withHostFigures } from '../../store/host-figures.ts';
import { ImageUrls } from '../../render/image-urls.ts';
import { changes } from '../../changes/changes-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { markAt, reviewMarks } from '../../comments/margin-view.ts';
import type { ReviewMark } from '../../comments/margin-view.ts';
import { requestReveal } from '../../store/editor-bridge.ts';
import { pageMarks } from '../../store/page-marks.ts';
import { attachText, cardsOf } from '../review-margin/review-margin.ts';
import '../preview-zoom/preview-zoom.ts';
import type { PreviewZoomComponent } from '../preview-zoom/preview-zoom.ts';
import { lockPage, scrollLock } from '../../scroll-lock/scroll-lock-service.ts';
import { passKey } from '../../preview-window/preview-window.ts';
import { themeStore } from '../../theme/theme-service.ts';
import { hosted } from '../../policy/policy-service.ts';
import template from './latex-preview.html?raw';
import style from './latex-preview.css?raw';

const PREVIEW_DEBOUNCE_MS = 150;
const ZOOM_PREF = 'previewZoom';
/** Its own window is another size, on perhaps another screen. */
const WINDOW_ZOOM_PREF = 'previewWindowZoom';
const MARKS_PREF = 'page-marks';

/**
 * The app's preview: a PreviewFrame (the isolated, printable iframe) whose
 * host is the app's stores. The embeddable <latex-document> is the same
 * frame with its inputs set by the embedding page (ADR 0032).
 */
export class LatexPreviewComponent extends BaseComponent {
  static tagName = 'latex-preview';
  preview!: PreviewFrame;
  imageUrls = new ImageUrls();

  constructor() {
    super(template, style);
  }

  /** Moved to its own window or back (#306), which loads the frame again. */
  connectedCallback() {
    const moved = this.preview !== undefined;
    super.connectedCallback();
    if (moved) void this.load();
  }

  get zoomPref() {
    return this.ownerDocument === document ? ZOOM_PREF : WINDOW_ZOOM_PREF;
  }

  init() {
    this.preview = new PreviewFrame(
      this.querySelector('iframe')!,
      () => ({
        source: documentStore.getState().source,
        bibFiles: bibStore.getState().sources,
        images: withHostFigures(this.imageUrls.update(imageStore.getState())),
      }),
      (source, result) =>
        // The language worker reports the parse and structure findings
        // (ADR 0026); without it, the preview reports them all.
        diagnosticsStore.setState({
          source,
          diagnostics: diagnosticsStore.getState().language
            ? result.renderDiagnostics
            : result.diagnostics,
        })
    );
    // A host's figure is the host's to show (ADR 0101).
    this.preview.onFigureOpen = (name) => {
      if (Object.hasOwn(hostFigures.getState().images, name))
        hostFigures.dispatchEvent(new CustomEvent('open', { detail: name }));
    };
    this.preview.readable = hosted !== null;
    // Around the page, the host's line colour stands for a desk (ADR 0104).
    const dress = () =>
      this.preview.setDesk(themeStore.getState().theme?.colors?.border ?? null);
    themeStore.addEventListener('change', dress);
    dress();
    this.querySelector<PreviewZoomComponent>('preview-zoom')!.connect(
      this.preview
    );
    this.preview.addEventListener('zoom', () =>
      writePref(this.zoomPref, String(this.preview.zoom))
    );
    void this.load().then(() => {
      this.listen();
      this.showMarks();
      this.showLock();
      this.connectPage();
    });
  }

  /** Start the frame, which is a new window each time it is put somewhere. */
  async load() {
    this.preview.stop();
    this.preview.setZoom(parseZoom(readPref(this.zoomPref)));
    await this.preview.start();
    if (this.#connected) this.connectPage();
  }

  /** Comments and tracked changes on the page (ADR 0043). */
  showMarks() {
    const { preview } = this;
    const toggle = this.querySelector<HTMLButtonElement>('.marks-toggle')!;
    const cards = cardsOf('page');
    const update = () => {
      const { source } = documentStore.getState();
      const c = comments.store.getState();
      const s = changes.store.getState();
      const marks = (this.marks = reviewMarks(c, s));
      toggle.hidden = !marks.length;
      const { on } = pageMarks.getState();
      toggle.setAttribute('aria-pressed', String(on));
      // Mid-switch, they can still be another document's.
      const current = c.source === source && s.source === source;
      if (!on || !marks.length) preview.setMarks(source, null);
      else if (current) preview.setMarks(source, marks);
    };
    pageMarks.setState({ on: readPref(MARKS_PREF) === 'true' });
    for (const store of [comments.store, changes.store, documentStore])
      store.addEventListener('change', update);
    pageMarks.addEventListener('change', update);
    toggle.addEventListener('click', () => {
      const on = !pageMarks.getState().on;
      writePref(MARKS_PREF, String(on));
      pageMarks.setState({ on });
    });
    preview.addEventListener('zoom', () => cards.relayout());
    preview.addEventListener('layout', () => cards.relayout());
    preview.addEventListener('rendered', () => cards.relayout());
    update();
  }

  #connected = false;
  marks: ReviewMark[] = [];

  /** What listens to the page's window, which is new each time it loads. */
  connectPage() {
    this.#connected = true;
    const { preview } = this;
    const win = preview.frame.contentWindow!;
    const cards = cardsOf('page');
    // Its keys never reach the app's shortcuts, so pass on those it doesn't
    // use (#218).
    win.addEventListener('keydown', passKey);
    // A click on a mark is a click on its card.
    win.addEventListener('click', (e) => {
      if (!pageMarks.getState().on) return;
      const at = preview.marks.sourceAt(win.document, e.clientX, e.clientY);
      const mark = at === null ? null : markAt(this.marks, at);
      if (!mark) return;
      requestReveal(mark);
      if (mark.group) changes.focus(mark.group);
      else {
        changes.focus(null);
        comments.focus(mark.thread!);
      }
    });

    attachText(
      'page',
      {
        topOf: (offset) => (preview.marks.box(offset)?.top ?? 0) + win.scrollY,
        contentHeight: () => win.document.documentElement.scrollHeight,
        scrollTop: () => win.scrollY,
        setScrollTop: (top) =>
          win.scrollTo({ top, left: win.scrollX, behavior: 'instant' }),
      },
      this
    );
    win.addEventListener('scroll', () => cards.scrolledTo(win.scrollY));
    lockPage(preview);
  }

  /** The editor and the page scroll together while it is pressed (ADR 0093). */
  showLock() {
    const toggle = this.querySelector('.lock-toggle')!;
    const show = () =>
      toggle.setAttribute(
        'aria-pressed',
        String(scrollLock.store.getState().on)
      );
    // The page knows its sources for marks, for the lock and for the cards.
    const locate = () =>
      this.preview.locate(
        scrollLock.store.getState().on || pageMarks.getState().level
      );
    scrollLock.store.addEventListener('change', show);
    scrollLock.store.addEventListener('change', locate);
    pageMarks.addEventListener('change', locate);
    toggle.addEventListener('click', () => scrollLock.toggle());
    show();
    locate();
  }

  listen() {
    const renderLater = debounce(
      (source: string) => this.preview.render(source),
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
    let { drawn } = hostFigures.getState();
    hostFigures.addEventListener('change', () => {
      if (hostFigures.getState().drawn === drawn) return;
      drawn = hostFigures.getState().drawn;
      renderLater(documentStore.getState().source);
    });
    printRequests.addEventListener(
      'print',
      (e) => void this.preview.print((e as CustomEvent<PrintJob>).detail)
    );
  }
}

if (!customElements.get(LatexPreviewComponent.tagName)) {
  customElements.define(LatexPreviewComponent.tagName, LatexPreviewComponent);
}
