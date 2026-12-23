/**
 * The emulator's embeddable components (ADR 0032), for pages other than
 * this app: <latex-document> (preview and print) and
 * <latex-source-editor> (Monaco with diagnostics). The host supplies the
 * files and receives the edits; nothing here touches the app's stores,
 * storage or network.
 */
export { LatexDocumentComponent } from '../components/latex-document/latex-document.ts';
export type {
  LatexRenderedDetail,
  LatexZoomDetail,
} from '../components/latex-document/latex-document.ts';
export { LatexSourceEditorComponent } from '../components/latex-source-editor/latex-source-editor.ts';
export type { Zoom } from '../render/zoom.ts';
export type { PreviewPrintJob } from '../render/preview-frame.ts';
export type { Diagnostic } from '../latex/diagnostics.ts';
