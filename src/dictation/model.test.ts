import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  ENGINE_API,
  INDEX,
  ModelError,
  downloadModel,
  neededFiles,
  percent,
  progressWords,
  readIndex,
  savedModel,
} from './model.ts';
import type { ModelDeps, ModelIndex, Role } from './model.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const CONTENT: [string, Role, string][] = [
  ['a.wasm', 'engine', 'plain engine'],
  ['b.wasm', 'engine-relaxed', 'fast engine'],
  ['pauses.bin', 'pauses', 'pauses'],
  ['english.bin', 'model', 'the model itself'],
];
const index = (): ModelIndex => ({
  api: ENGINE_API,
  files: CONTENT.map(([name, role, text]) => ({
    name,
    role,
    bytes: bytes(text).length,
    sha256: createHash('sha256').update(text).digest('hex'),
  })),
});

function setUp(relaxed = false) {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  const site = new Map<string, () => Response>([
    [INDEX, () => new Response(JSON.stringify(index()))],
    ...CONTENT.map(([name, , text]): [string, () => Response] => [
      name,
      () => new Response(text),
    ]),
  ]);
  const asked: string[] = [];
  const deps: ModelDeps = {
    relaxed,
    store: {
      get: async (name) => kept.get(name) ?? null,
      put: async (name, b) => void kept.set(name, b),
    },
    async fetch(name, signal) {
      signal.throwIfAborted();
      asked.push(name);
      return site.get(name)?.() ?? new Response('', { status: 404 });
    },
  };
  const stop = new AbortController();
  const shares: number[] = [];
  const download = () =>
    downloadModel(
      deps,
      (done, total) => shares.push(percent(done, total)),
      stop.signal
    );
  return { kept, site, asked, deps, stop, shares, download };
}

const says = (message: RegExp) => (e: unknown) =>
  e instanceof ModelError && message.test(e.message);

describe('the list of files', () => {
  test('is refused when it isn’t one, or is for another engine', () => {
    assert.ok(readIndex(JSON.stringify(index())));
    assert.equal(readIndex('<!doctype html>'), null);
    assert.equal(readIndex('null'), null);
    assert.equal(readIndex(JSON.stringify({ ...index(), api: 9 })), null);
    const [file] = index().files;
    for (const bad of [
      { name: '../x' },
      { role: 'other' },
      { bytes: 0 },
      { sha256: 'x' },
    ])
      assert.equal(
        readIndex(
          JSON.stringify({ api: ENGINE_API, files: [{ ...file, ...bad }] })
        ),
        null
      );
  });

  test('names one engine: the fast one where it runs and is there', () => {
    const names = (relaxed: boolean, i = index()) =>
      neededFiles(i, relaxed).map((f) => f.name);
    assert.deepEqual(names(false), ['a.wasm', 'pauses.bin', 'english.bin']);
    assert.deepEqual(names(true), ['b.wasm', 'pauses.bin', 'english.bin']);
    const without = index();
    without.files.splice(1, 1);
    assert.deepEqual(names(true, without), names(false));
  });
});

describe('the download', () => {
  test('fetches the files once, with the share done, and keeps them', async () => {
    const { deps, download, shares, asked } = setUp(true);
    assert.equal(await savedModel(deps), null);
    await download();
    assert.equal(shares[0], 0);
    assert.equal(shares.at(-1), 100);
    assert.deepEqual(
      shares,
      shares.toSorted((a, b) => a - b)
    );
    assert.deepEqual(asked, [INDEX, 'b.wasm', 'pauses.bin', 'english.bin']);
    const saved = await savedModel(deps);
    assert.deepEqual(saved, {
      engine: bytes('fast engine'),
      pauses: bytes('pauses'),
      model: bytes('the model itself'),
    });
  });

  test('one that was cut short is refused, and trying again goes on', async () => {
    const { deps, download, site, asked } = setUp();
    const good = site.get('english.bin')!;
    for (const bad of [
      'the model',
      'the model itself, and more',
      'the MODEL itself',
    ]) {
      site.set('english.bin', () => new Response(bad));
      await assert.rejects(download, says(/cut short or damaged/));
    }
    site.set(
      'english.bin',
      () =>
        new Response(
          new ReadableStream({ start: (c) => c.error(new Error('gone')) })
        )
    );
    await assert.rejects(download, says(/cut short or damaged/));
    assert.equal(await savedModel(deps), null);
    asked.length = 0;
    site.set('english.bin', good);
    await download();
    assert.deepEqual(asked, [INDEX, 'english.bin']);
    assert.ok(await savedModel(deps));
  });

  test('says when there is no model, no network or no room', async () => {
    const { deps, download, site } = setUp();
    site.set(INDEX, () => new Response('<!doctype html>'));
    await assert.rejects(download, says(/comes without the speech model/));
    site.delete(INDEX);
    await assert.rejects(download, says(/comes without the speech model/));
    site.set(INDEX, () => new Response('', { status: 503 }));
    await assert.rejects(download, says(/HTTP 503/));
    site.set(INDEX, () => new Response(JSON.stringify(index())));
    const { put } = deps.store;
    deps.store.put = async () => {
      throw new Error('quota');
    };
    await assert.rejects(download, says(/no room/));
    deps.store.put = put;
    deps.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(download, says(/Check the connection/));
  });

  test('stops when asked', async () => {
    const { deps, download, stop } = setUp();
    stop.abort();
    await assert.rejects(download, { name: 'AbortError' });
    assert.equal(await savedModel(deps), null);
  });

  test('a file the browser has cleared makes it missing', async () => {
    const { deps, download, kept } = setUp();
    await download();
    kept.delete('pauses.bin');
    assert.equal(await savedModel(deps), null);
  });
});

test('the share done, in words', () => {
  assert.equal(progressWords(0, 36_219_000), '0% (0 of 36 MB)');
  assert.equal(progressWords(15_300_000, 36_219_000), '42% (15 of 36 MB)');
  assert.equal(progressWords(36_218_999, 36_219_000), '99% (36 of 36 MB)');
  assert.equal(progressWords(36_219_000, 36_219_000), '100% (36 of 36 MB)');
  assert.equal(progressWords(0, 0), '0% (0.00 of 0.00 MB)');
});
