/**
 * The speech model's files (#242, ADR 0085): which to fetch, fetching them
 * once with the share done, and checking that they arrived whole. They are
 * on the app's own site, put there by scripts/get-dictation.ts. Pure: the
 * network and the place they are kept are passed in.
 */

/** The TinyASR interface this app is written for (tinyasr_version). */
export const ENGINE_API = 10;

export const INDEX = 'files.json';

export type Role = 'model' | 'pauses' | 'engine' | 'engine-relaxed';
const ROLES: readonly string[] = [
  'model',
  'pauses',
  'engine',
  'engine-relaxed',
];

export interface ModelFile {
  name: string;
  role: Role;
  bytes: number;
  sha256: string;
}

export interface ModelIndex {
  api: number;
  files: ModelFile[];
}

/** What went wrong, in words for the author. */
export class ModelError extends Error {}

/** files.json; null when it isn't one this app can use. */
export function readIndex(text: string): ModelIndex | null {
  let json: Partial<ModelIndex> | null;
  try {
    json = JSON.parse(text);
  } catch {
    // A site without the model may answer with its start page.
    return null;
  }
  if (json?.api !== ENGINE_API || !Array.isArray(json.files)) return null;
  const good = json.files.every(
    (f) =>
      /^[\w.-]+$/.test(f?.name) &&
      ROLES.includes(f.role) &&
      f.bytes > 0 &&
      /^[0-9a-f]{64}$/.test(f.sha256)
  );
  return good ? { api: json.api, files: json.files } : null;
}

/** One engine: the faster build where the browser can run it. */
export function neededFiles(index: ModelIndex, relaxed: boolean): ModelFile[] {
  const fast = relaxed && index.files.some((f) => f.role === 'engine-relaxed');
  return index.files.filter(
    (f) => f.role !== (fast ? 'engine' : 'engine-relaxed')
  );
}

/** Where the files are kept: the browser's Cache Storage. */
export interface ModelStore {
  get(name: string): Promise<Uint8Array<ArrayBuffer> | null>;
  put(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
}

export interface ModelDeps {
  store: ModelStore;
  fetch(name: string, signal: AbortSignal): Promise<Response>;
  /** The browser runs WebAssembly's relaxed SIMD. */
  relaxed: boolean;
}

export type ModelBytes = Record<
  'model' | 'pauses' | 'engine',
  Uint8Array<ArrayBuffer>
>;

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

const text = new TextDecoder();

/** The files as they were kept, or null when any is missing. */
export async function savedModel(deps: ModelDeps): Promise<ModelBytes | null> {
  // Written last, so with it the others are there, unless the browser or
  // the user has cleared some.
  const kept = await deps.store.get(INDEX);
  const index = kept && readIndex(text.decode(kept));
  if (!index) return null;
  const found: Partial<ModelBytes> = {};
  for (const f of neededFiles(index, deps.relaxed)) {
    const bytes = await deps.store.get(f.name);
    if (bytes?.length !== f.bytes) return null;
    found[f.role === 'engine-relaxed' ? 'engine' : f.role] = bytes;
  }
  const { model, pauses, engine } = found;
  return model && pauses && engine ? { model, pauses, engine } : null;
}

async function get(deps: ModelDeps, name: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await deps.fetch(name, signal);
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ModelError(
      'The speech model couldn’t be downloaded. Check the connection and try again.',
      { cause: e }
    );
  }
  if (response.ok) return response;
  throw new ModelError(
    response.status === 404
      ? 'This copy of the app comes without the speech model.'
      : `The speech model couldn’t be downloaded (HTTP ${response.status}). Try again later.`
  );
}

/**
 * Fetch what is missing. Files that arrived whole are kept at once, so
 * trying again goes on with the others.
 */
export async function downloadModel(
  deps: ModelDeps,
  progress: (done: number, total: number) => void,
  signal: AbortSignal
): Promise<void> {
  const list = new Uint8Array(
    await (await get(deps, INDEX, signal)).arrayBuffer()
  );
  const index = readIndex(text.decode(list));
  if (!index)
    throw new ModelError(
      'This copy of the app comes without the speech model.'
    );
  const files = neededFiles(index, deps.relaxed);
  const total = files.reduce((n, f) => n + f.bytes, 0);
  let done = 0;
  progress(done, total);
  for (const f of files) {
    const kept = await deps.store.get(f.name);
    if (kept?.length !== f.bytes || (await sha256(kept)) !== f.sha256) {
      const bytes = await read(await get(deps, f.name, signal), f, (n) =>
        progress(done + n, total)
      );
      signal.throwIfAborted();
      await keep(deps.store, f.name, bytes);
    }
    done += f.bytes;
    progress(done, total);
  }
  signal.throwIfAborted();
  await keep(deps.store, INDEX, list);
}

async function keep(
  store: ModelStore,
  name: string,
  bytes: Uint8Array<ArrayBuffer>
) {
  try {
    await store.put(name, bytes);
  } catch (e) {
    throw new ModelError(
      'The speech model couldn’t be kept: the browser has no room for it.',
      { cause: e }
    );
  }
}

/** A response's body, as long and with the hash the index says. */
async function read(
  response: Response,
  file: ModelFile,
  progress: (bytes: number) => void
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(file.bytes);
  const broken = (cause?: unknown) =>
    new ModelError('The download was cut short or damaged. Try again.', {
      cause,
    });
  let at = 0;
  const reader = response.body!.getReader();
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>;
    try {
      part = await reader.read();
    } catch (e) {
      throw broken(e);
    }
    if (part.done) break;
    if (at + part.value.length > bytes.length) {
      void reader.cancel();
      throw broken();
    }
    bytes.set(part.value, at);
    at += part.value.length;
    progress(at);
  }
  if (at !== bytes.length || (await sha256(bytes)) !== file.sha256)
    throw broken();
  return bytes;
}

/** "42% (15 of 36 MB)"; 100% only when all of it is here. */
export function progressWords(done: number, total: number): string {
  const mb = (n: number) =>
    total < 1e6 ? (n / 1e6).toFixed(2) : Math.floor(n / 1e6 + 0.05);
  return `${percent(done, total)}% (${mb(done)} of ${mb(total)} MB)`;
}

export const percent = (done: number, total: number): number =>
  total ? Math.floor((100 * done) / total) : 0;
