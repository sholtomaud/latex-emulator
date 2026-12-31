/**
 * The dictation worker (ADR 0085): the speech engine, off the main thread.
 * The page's policy allows no WebAssembly; a worker from the app's own site
 * has a policy of its own.
 */
import { SpeechEngine } from './engine.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

const scope = self as unknown as {
  addEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
  postMessage(message: FromWorker): void;
};

let engine: SpeechEngine | null = null;

async function take(m: ToWorker) {
  if (m.type === 'load') {
    engine = await SpeechEngine.load(m.files);
    scope.postMessage({ type: 'loaded' });
  } else if (m.type === 'start') engine?.start(m.words);
  else if (m.type === 'audio') {
    const events = engine?.push(m.pcm) ?? [];
    if (events.length) scope.postMessage({ type: 'heard', events });
  } else {
    scope.postMessage({ type: 'heard', events: engine?.finish() ?? [] });
    scope.postMessage({ type: 'stopped' });
  }
}

scope.addEventListener('message', (e: MessageEvent<ToWorker>) =>
  take(e.data).catch((error) =>
    scope.postMessage({
      type: 'failed',
      message: error instanceof Error ? error.message : String(error),
    })
  )
);
