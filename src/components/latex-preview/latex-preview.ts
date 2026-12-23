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
import { ImageUrls } from '../../render/image-urls.ts';
import '../preview-zoom/preview-zoom.ts';
import type { PreviewZoomComponent } from '../preview-zoom/preview-zoom.ts';
import template from './latex-preview.html?raw';
import style from './latex-preview.css?raw';

export { isPrintShortcut } from '../../render/preview-frame.ts';

const PREVIEW_DEBOUNCE_MS = 150;
const ZOOM_PREF = 'previewZoom';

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

  init() {
    this.preview = new PreviewFrame(
      this.querySelector('iframe')!,
      () => ({
        source: documentStore.getState().source,
        bibFiles: bibStore.getState().sources,
        images: this.imageUrls.update(imageStore.getState()),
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
    this.preview.setZoom(parseZoom(readPref(ZOOM_PREF)));
    this.querySelector<PreviewZoomComponent>('preview-zoom')!.connect(
      this.preview
    );
    this.preview.addEventListener('zoom', () =>
      writePref(ZOOM_PREF, String(this.preview.zoom))
    );
    void this.preview.start().then(() => this.listen());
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
    printRequests.addEventListener(
      'print',
      (e) => void this.preview.print((e as CustomEvent<PrintJob>).detail)
    );
  }
}

if (!customElements.get(LatexPreviewComponent.tagName)) {
  customElements.define(LatexPreviewComponent.tagName, LatexPreviewComponent);
}
