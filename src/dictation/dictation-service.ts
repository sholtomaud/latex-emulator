/**
 * Dictation in the browser (#242, ADR 0085): the model's files in Cache
 * Storage, the engine in a worker, and the text at the cursor.
 */
import { ramOnly } from '../policy/policy-service.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import {
  caretStore,
  requestEdits,
  requestReveal,
} from '../store/editor-bridge.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { DictationController } from './controller.ts';
import type { Engine, EngineEvents } from './controller.ts';
import { expectedWords } from './expected-words.ts';
import { openMicrophone } from './microphone.ts';
import { downloadModel, savedModel } from './model.ts';
import type { ModelBytes, ModelDeps, ModelStore } from './model.ts';
import { placeText } from './placing.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

/** Not `latex-emulator-…`: a new release clears those (public/sw.js). */
const CACHE = 'dictation-model';

const urlOf = (name: string) =>
  new URL(
    `${window.BOBA_BASE_URL ?? '/'}dictation/${name}`,
    window.location.href
  ).href;

const cacheStore: ModelStore = {
  async get(name) {
    const found = await (await caches.open(CACHE)).match(urlOf(name));
    return found ? new Uint8Array(await found.arrayBuffer()) : null;
  },
  async put(name, bytes) {
    await (await caches.open(CACHE)).put(urlOf(name), new Response(bytes));
  },
};

/** For a tab that keeps nothing (ADR 0065), or without Cache Storage. */
function memoryStore(): ModelStore {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    get: async (name) => kept.get(name) ?? null,
    put: async (name, bytes) => void kept.set(name, bytes),
  };
}

/** (module (func (result v128) i32.const 1 i8x16.splat i32.const 2 i8x16.splat i8x16.relaxed_swizzle)) */
const RELAXED = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1,
  13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11,
];

const model: ModelDeps = {
  store: ramOnly || !('caches' in window) ? memoryStore() : cacheStore,
  // Kept by us, so not in the browser's own cache as well.
  fetch: (name, signal) => fetch(urlOf(name), { signal, cache: 'no-store' }),
  relaxed: WebAssembly.validate(new Uint8Array(RELAXED)),
};

function startEngine(files: ModelBytes, events: EngineEvents): Promise<Engine> {
  const worker = new Worker(new URL('./dictation.worker.ts', import.meta.url), {
    type: 'module',
    name: 'dictation',
  });
  const send = (m: ToWorker, move: Transferable[] = []) =>
    worker.postMessage(m, move);
  return new Promise((resolve, reject) => {
    let loaded = false;
    const failed = (message: string) => {
      if (loaded) return events.failed(message);
      worker.terminate();
      reject(new Error(message));
    };
    worker.addEventListener('error', (e) =>
      failed(e.message || 'it could not start.')
    );
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'heard') events.heard(data.events);
      else if (data.type === 'stopped') events.stopped();
      else if (data.type === 'failed') failed(data.message);
      else {
        loaded = true;
        resolve({
          start: (words) => send({ type: 'start', words }),
          push: (pcm) => send({ type: 'audio', pcm }, [pcm.buffer]),
          stop: () => send({ type: 'stop' }),
          close: () => worker.terminate(),
        });
      }
    });
    send({ type: 'load', files });
  });
}

export const dictation = new DictationController({
  saved: () => savedModel(model),
  download: (progress, signal) => downloadModel(model, progress, signal),
  engine: startEngine,
  microphone: openMicrophone,
  words: () =>
    expectedWords(
      documentStore.getState().source,
      Object.values(bibStore.getState().sources)
    ),
  insert(text, join) {
    const { source } = documentStore.getState();
    const { offset } = caretStore.getState();
    const edit = placeText(source, offset, text, join);
    if (!requestEdits([edit])) return false;
    // The cursor was outside the text: go on from here.
    if (edit.start !== offset) {
      const at = edit.start + edit.text.trimEnd().length;
      requestReveal({ start: at, end: at });
    }
    return true;
  },
});

// What is said is for the document it was said to.
let open = workspaceStore.getState().activeId;
workspaceStore.addEventListener('change', () => {
  const { activeId } = workspaceStore.getState();
  if (activeId !== open) dictation.stop();
  open = activeId;
});
