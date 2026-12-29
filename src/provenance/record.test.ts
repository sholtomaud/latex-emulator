import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { detailsFrom } from './details.ts';
import { MemoryProvenance, ProvenanceRecords } from './provenance-records.ts';
import { lastPublished, parseProvenance, stampProof } from './record.ts';
import type { Deposit, ProvenanceRecord } from './record.ts';
import { versionFiles } from './version-files.ts';
import { unzip } from '../util/zip.ts';

const deposit = (over: Partial<Deposit> = {}): Deposit => ({
  id: 1,
  sandbox: false,
  doi: '10.5281/zenodo.1',
  conceptDoi: '',
  url: 'https://zenodo.org/records/1',
  bucket: 'https://zenodo.org/api/files/b',
  published: true,
  at: 1,
  files: ['p.tex'],
  ...over,
});
const timestamp = { authority: 'a', at: 5, reply: 'AA==', chain: 'PEM' };
const record = (over: Partial<ProvenanceRecord> = {}): ProvenanceRecord => ({
  documentId: 'd',
  versions: { v1: { timestamp, deposit: deposit() } },
  details: detailsFrom(''),
  updatedAt: 9,
  ...over,
});

test('a trial’s DOI is not printed', () => {
  assert.deepEqual(stampProof(undefined), {});
  assert.deepEqual(stampProof({ timestamp, deposit: deposit() }), {
    doi: '10.5281/zenodo.1',
    timestampedAt: 5,
  });
  assert.deepEqual(stampProof({ deposit: deposit({ sandbox: true }) }), {});
});

test('lastPublished: the newest, of the same site', () => {
  const versions = {
    a: { deposit: deposit({ id: 1, at: 1 }) },
    b: { deposit: deposit({ id: 2, at: 2 }) },
    c: { deposit: deposit({ id: 3, at: 3, published: false }) },
    d: { deposit: deposit({ id: 4, at: 4, sandbox: true }) },
    e: {},
  };
  assert.equal(lastPublished(record({ versions }), false)?.id, 2);
  assert.equal(lastPublished(record({ versions }), true)?.id, 4);
  assert.equal(lastPublished(null, false), undefined);
});

describe('parseProvenance', () => {
  test('a good record comes back whole', () => {
    assert.deepEqual(
      parseProvenance(JSON.parse(JSON.stringify(record()))),
      record()
    );
  });
  test('what can’t be read is left out, and links lead to Zenodo only', () => {
    for (const bad of [null, 1, {}, { documentId: 'd', versions: [] }])
      assert.equal(parseProvenance(bad), null);
    assert.deepEqual(
      parseProvenance({
        documentId: 'd',
        versions: {
          a: 1,
          b: { timestamp: {}, deposit: { id: 'x' } },
          c: {
            timestamp: { authority: 'a', at: 5, reply: '' },
            deposit: {
              id: 1,
              doi: 'x',
              at: 1,
              url: 'javascript:alert(1)',
              bucket: 'https://zenodo.org.evil.example/',
            },
          },
        },
      }),
      {
        documentId: 'd',
        versions: {
          b: {},
          c: {
            timestamp: { authority: 'a', at: 5, reply: '' },
            deposit: {
              id: 1,
              sandbox: false,
              doi: 'x',
              conceptDoi: '',
              url: '',
              bucket: '',
              published: false,
              at: 1,
              files: [],
            },
          },
        },
        updatedAt: 0,
      }
    );
  });
});

test('an archive.org item is kept by a name that can only be a name', () => {
  const read = (archive: unknown) =>
    parseProvenance({ documentId: 'd', versions: { a: { archive } } })!.versions
      .a.archive;
  const item = { id: 'light-v1.0.0', at: 3, same: ['a.tex'] };
  assert.deepEqual(read(item), item);
  assert.deepEqual(read({ ...item, same: 1 })?.same, []);
  assert.equal(read({ ...item, id: '../evil' }), undefined);
  assert.equal(read({ id: 'light' }), undefined);
});

describe('ProvenanceRecords', () => {
  test('changes made at once are all kept', async () => {
    const db = new MemoryProvenance();
    const r = new ProvenanceRecords(db, () => 7);
    await r.open('d');
    await Promise.all([
      r.setProof('d', 'v1', { timestamp }),
      r.setProof('d', 'v1', { deposit: deposit() }),
      r.setProof('d', 'v2', { timestamp }),
      r.setDetails('e', detailsFrom('')),
    ]);
    const now = r.store.getState().record!;
    assert.deepEqual(now.versions, {
      v1: { timestamp, deposit: deposit() },
      v2: { timestamp },
    });
    assert.equal(now.updatedAt, 7);
    assert.equal((await r.all()).length, 2);
    await r.forget('e');
    await r.open('empty');
    await db.put({ documentId: 'empty', versions: {}, updatedAt: 0 });
    assert.deepEqual(
      (await r.all()).map((x) => x.documentId),
      ['d']
    );
  });
  test('a restored record shows at once; a slow read of another doesn’t', async () => {
    const db = new MemoryProvenance();
    const r = new ProvenanceRecords(db, () => 7);
    const slow = r.open('a');
    await r.open('d');
    await slow;
    assert.equal(r.store.getState().record!.documentId, 'd');
    await r.restore(record());
    assert.deepEqual(r.store.getState().record, record());
    await r.restore(record({ documentId: 'z' }));
    assert.equal(r.store.getState().record!.documentId, 'd');
  });
});

describe('versionFiles', () => {
  const input = {
    name: 'My Paper',
    source: String.raw`\documentclass{article}\begin{document}\cite{a}\bibliography{refs}\end{document}`,
    bibFiles: { refs: '@misc{a, title={A}}\n@misc{b, title={B}}' },
    images: [{ name: 'f.png', bytes: new Uint8Array([1]) }],
  };
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  test('the exact source, what it cites, and its timestamp', async () => {
    const files = await versionFiles(
      'my-paper-v1.0.0.tex',
      input,
      timestamp,
      new Date()
    );
    assert.deepEqual(
      files.map((f) => f.path),
      ['my-paper-v1.0.0.tex', 'refs.bib', 'my-paper-v1.0.0.tex.tsr']
    );
    assert.equal(text(files[0].bytes), input.source);
    assert.doesNotMatch(text(files[1].bytes), /@misc\{b/);
  });
  test('with figures, the project too', async () => {
    const source = input.source.replace('\\cite{a}', '\\includegraphics{f}');
    const files = await versionFiles(
      'p-v1.0.0.tex',
      { ...input, source },
      undefined,
      new Date()
    );
    const project = files.find((f) => f.path === 'p-v1.0.0-project.zip')!;
    const inside = await unzip(project.bytes as Uint8Array<ArrayBuffer>);
    assert.ok(inside.some((f) => f.path === 'my-paper/f.png'));
  });
});
