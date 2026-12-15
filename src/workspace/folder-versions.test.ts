import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  VERSION_INDEX,
  parseVersionIndex,
  readVersions,
  saveVersions,
  versionPath,
} from './folder-versions.ts';
import type { FolderVersion } from './folder-versions.ts';
import type { ProjectDirectory } from './folder-save.ts';

const text = (s: string) => new TextEncoder().encode(s);
const decode = (b: Uint8Array) => new TextDecoder().decode(b);
const sha = (s: string) => createHash('sha256').update(text(s)).digest('hex');

function fakeDir(files: Record<string, string> = {}) {
  const store = new Map<string, Uint8Array>(
    Object.entries(files).map(([p, v]) => [p, text(v)])
  );
  const writes: string[] = [];
  const dir: ProjectDirectory = {
    name: 'paper',
    async read(path) {
      return store.get(path) ?? null;
    },
    async write(path, bytes) {
      writes.push(path);
      store.set(path, bytes);
    },
    async list() {
      return [...store.keys()];
    },
  };
  const json = () => JSON.parse(decode(store.get(VERSION_INDEX)!));
  return { dir, store, writes, json };
}

const v = (
  version: string,
  source: string,
  extra: Partial<FolderVersion> = {}
): FolderVersion => ({
  version,
  source,
  sha256: sha(source),
  createdAt: Date.UTC(2026, 11, 1, 9, 30),
  ...extra,
});

describe('versionPath', () => {
  test('versions/<the .tex name>-v<version>.tex', () => {
    assert.equal(
      versionPath('paper.tex', '1.2.0'),
      'versions/paper-v1.2.0.tex'
    );
    assert.equal(
      versionPath('My Paper.TEX', '0.0.1'),
      'versions/My Paper-v0.0.1.tex'
    );
  });
});

describe('saveVersions', () => {
  test('writes each version once and an index with date, SHA-256 and label', async () => {
    const { dir, store, writes, json } = fakeDir();
    const r = await saveVersions(dir, 'paper.tex', [
      v('0.2.0', 'two', { label: 'submitted' }),
      v('0.1.0', 'one'),
    ]);
    assert.deepEqual(r.written, [
      'versions/paper-v0.2.0.tex',
      'versions/paper-v0.1.0.tex',
    ]);
    assert.deepEqual(r.kept, []);
    assert.deepEqual(writes, [...r.written, VERSION_INDEX]);
    assert.equal(decode(store.get('versions/paper-v0.2.0.tex')!), 'two');
    assert.deepEqual(json(), {
      format: 1,
      document: 'paper.tex',
      versions: [
        {
          version: '0.2.0',
          file: 'paper-v0.2.0.tex',
          created: '2026-12-01T09:30:00.000Z',
          sha256: sha('two'),
          label: 'submitted',
        },
        {
          version: '0.1.0',
          file: 'paper-v0.1.0.tex',
          created: '2026-12-01T09:30:00.000Z',
          sha256: sha('one'),
        },
      ],
    });
  });

  test('a second save writes nothing new; a relabel rewrites only the index', async () => {
    const { dir, writes, json } = fakeDir();
    await saveVersions(dir, 'paper.tex', [v('0.1.0', 'one')]);
    writes.length = 0;
    const same = await saveVersions(dir, 'paper.tex', [v('0.1.0', 'one')]);
    assert.deepEqual(same.written, []);
    assert.deepEqual(writes, []);
    await saveVersions(dir, 'paper.tex', [
      v('0.1.0', 'one', { label: 'published' }),
    ]);
    assert.deepEqual(writes, [VERSION_INDEX]);
    assert.equal(json().versions[0].label, 'published');
  });

  test('a version file that differs in the folder is never overwritten', async () => {
    const { dir, store, json } = fakeDir({
      'versions/paper-v0.1.0.tex': 'edited elsewhere',
    });
    const r = await saveVersions(dir, 'paper.tex', [v('0.1.0', 'one')]);
    assert.deepEqual(r.written, []);
    assert.deepEqual(r.kept, ['versions/paper-v0.1.0.tex']);
    assert.equal(
      decode(store.get('versions/paper-v0.1.0.tex')!),
      'edited elsewhere'
    );
    // The index doesn't vouch for a file whose text isn't that version's.
    assert.deepEqual(json().versions, []);
  });

  test('index entries for versions this browser lacks are kept', async () => {
    const theirs = {
      version: '0.3.0',
      file: 'paper-v0.3.0.tex',
      created: '2026-12-02T00:00:00.000Z',
      sha256: sha('three'),
    };
    const { dir, json } = fakeDir({
      [VERSION_INDEX]: JSON.stringify({
        format: 1,
        document: 'paper.tex',
        versions: [theirs],
      }),
    });
    await saveVersions(dir, 'paper.tex', [v('0.1.0', 'one')]);
    assert.deepEqual(
      json().versions.map((e: { version: string }) => e.version),
      ['0.3.0', '0.1.0']
    );
    assert.deepEqual(json().versions[0], theirs);
  });

  test('no versions, no index', async () => {
    const { dir, writes } = fakeDir();
    const r = await saveVersions(dir, 'paper.tex', []);
    assert.deepEqual(r, { written: [], kept: [] });
    assert.deepEqual(writes, []);
  });
});

describe('parseVersionIndex', () => {
  test('anything unreadable is an empty index', () => {
    assert.deepEqual(parseVersionIndex('not json'), []);
    assert.deepEqual(parseVersionIndex('[]'), []);
    assert.deepEqual(parseVersionIndex('{"versions": 3}'), []);
  });

  test('entries without a semantic version, a safe file name or a hash are dropped', () => {
    const ok = {
      version: '1.0.0',
      file: 'paper-v1.0.0.tex',
      created: '2026-12-01T00:00:00.000Z',
      sha256: sha('x'),
    };
    const entries = parseVersionIndex(
      JSON.stringify({
        versions: [
          ok,
          { ...ok, version: 'v1' },
          { ...ok, file: '../paper.tex' },
          { ...ok, file: 'sub/paper.tex' },
          { ...ok, sha256: 'abc' },
          { ...ok, label: 42 },
          null,
        ],
      })
    );
    assert.deepEqual(entries, [ok, { ...ok }]);
    assert.equal(entries[1].label, undefined);
  });
});

describe('readVersions', () => {
  test('brings back versions whose files match their SHA-256', async () => {
    const { dir } = fakeDir();
    await saveVersions(dir, 'paper.tex', [
      v('0.2.0', 'two', { label: 'submitted' }),
      v('0.1.0', 'one'),
    ]);
    const r = await readVersions(dir);
    assert.deepEqual(r.rejected, []);
    assert.deepEqual(r.versions, [
      v('0.2.0', 'two', { label: 'submitted' }),
      v('0.1.0', 'one'),
    ]);
  });

  test('a missing or altered file is reported, not imported', async () => {
    const { dir, store } = fakeDir();
    await saveVersions(dir, 'paper.tex', [
      v('0.3.0', 'three'),
      v('0.2.0', 'two'),
      v('0.1.0', 'one'),
    ]);
    store.delete('versions/paper-v0.3.0.tex');
    store.set('versions/paper-v0.2.0.tex', text('tampered'));
    const r = await readVersions(dir);
    assert.deepEqual(
      r.versions.map((x) => x.version),
      ['0.1.0']
    );
    assert.deepEqual(r.rejected, [
      'versions/paper-v0.3.0.tex is missing',
      'versions/paper-v0.2.0.tex doesn’t match its SHA-256',
    ]);
  });

  test('a folder with no versions/ has none', async () => {
    const { dir } = fakeDir({ 'paper.tex': 'x' });
    assert.deepEqual(await readVersions(dir), { versions: [], rejected: [] });
  });

  test('an unreadable date becomes 0 rather than dropping the version', async () => {
    const { dir } = fakeDir({
      'versions/paper-v1.0.0.tex': 'one',
      [VERSION_INDEX]: JSON.stringify({
        versions: [
          {
            version: '1.0.0',
            file: 'paper-v1.0.0.tex',
            created: 'yesterday',
            sha256: sha('one'),
          },
        ],
      }),
    });
    const r = await readVersions(dir);
    assert.equal(r.versions[0].createdAt, 0);
  });
});
