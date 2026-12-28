import { LanguageClient } from './language-client.ts';
import { documentStore } from '../store/document-store.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { bibStore } from '../store/bib-store.ts';
import { styleStore } from '../store/style-store.ts';
import { debounce } from '../util/debounce.ts';

/**
 * Browser wiring for the language worker (ADR 0026): every change of the
 * text is sent to it, and its findings go to the diagnostics store beside
 * the preview's; so does the references library, for citation lookups.
 * Without a worker (it failed to start), the preview reports the syntax
 * findings, citation lookups run on the main thread, and lint is off.
 */
let client: LanguageClient | null = null;

/** Short: the work is off the main thread, but each request is a full parse. */
const SEND_MS = 100;

export function startLanguageService(): void {
  if (client || typeof Worker === 'undefined') return;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./language.worker.ts', import.meta.url), {
      type: 'module',
      name: 'language',
    });
  } catch (error) {
    console.warn('The language worker could not start; lint is off.', error);
    return;
  }
  const started = new LanguageClient(worker, (source, diagnostics, sections) =>
    diagnosticsStore.setState({ language: { source, diagnostics, sections } })
  );
  client = started;
  worker.addEventListener('error', (error) => {
    console.warn('The language worker failed; lint is off.', error);
    started.dispose();
    if (client === started) client = null;
    diagnosticsStore.setState({ language: null });
  });
  const send = debounce(
    () => client?.analyze(documentStore.getState().source),
    SEND_MS
  );
  const style = () => client?.setStyle(styleStore.getState().style);
  style();
  styleStore.addEventListener('change', style);
  send();
  documentStore.addEventListener('change', send);
  // The references library, for citation typeahead and hovers.
  const library = () => client?.setLibrary(bibStore.getState().sources);
  library();
  bibStore.addEventListener('change', library);
}

/** The running language worker's client; null without one. */
export function languageClient(): LanguageClient | null {
  return client;
}
