import { LanguageClient } from './language-client.ts';
import { documentStore } from '../store/document-store.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { debounce } from '../util/debounce.ts';

/**
 * Browser wiring for the language worker (ADR 0026): every change of the
 * text is sent to it, and its findings go to the diagnostics store beside
 * the preview's. Without a worker (it failed to start) lint is just off.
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
  const started = new LanguageClient(worker, (source, diagnostics) =>
    diagnosticsStore.setState({ lint: { source, diagnostics } })
  );
  client = started;
  worker.addEventListener('error', (error) => {
    console.warn('The language worker failed; lint is off.', error);
    started.dispose();
    if (client === started) client = null;
    diagnosticsStore.setState({ lint: null });
  });
  const send = debounce(
    () => client?.analyze(documentStore.getState().source),
    SEND_MS
  );
  send();
  documentStore.addEventListener('change', send);
}
