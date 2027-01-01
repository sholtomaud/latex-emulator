/**
 * The emulator's embeddable components (ADR 0032, 0033), for pages other
 * than this app: <latex-document> (preview and print),
 * <latex-source-editor> (Monaco with diagnostics), and <latex-workbench>,
 * the two wired together. The host supplies the files and figures and
 * receives the edits; nothing here touches the app's stores, storage or
 * network. api.ts is the public interface; docs/embedding.md the guide.
 */
export { LatexDocumentComponent } from '../components/latex-document/latex-document.ts';
export { LatexSourceEditorComponent } from '../components/latex-source-editor/latex-source-editor.ts';
export { LatexWorkbenchComponent } from '../components/latex-workbench/latex-workbench.ts';
export { serveFrame } from './frame.ts';
export { connectApp, connectFrame } from './client.ts';
export { API_VERSION } from './version.ts';
export type * from './api.ts';
