import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SourceReader, workFor } from './source-evidence.ts';
import type { PluginCall } from './source-evidence.ts';

const BIB = `@article{odum_1996, author = {Odum, Howard}, title = {{Environmental} Accounting}, year = {1996}, doi = {10.1000/odum}, abstract = {Emergy  accounts.}}
@misc{site, title = {A page}, url = {https://doi.org/10.1000/site}}
@book{plain, title = {No {DOI}}, author = {Ray, A.}}`;
const SOURCES = { references: BIB };

function zotero(answers: Record<string, unknown>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const call: PluginCall = async (name, args) => {
    calls.push({ name, args });
    const a = answers[name];
    return typeof a === 'string'
      ? { ok: false, message: a }
      : { ok: true, result: a ?? {} };
  };
  return { call, calls };
}
const ITEM = {
  key: 'ABCD2345',
  title: 'Environmental accounting',
  citationKey: 'other',
};
const FULL = {
  search_items: { items: [{ key: 'NOPE2345', title: 'Other' }, ITEM] },
  get_item: { item: { fields: { abstractNote: 'From Zotero.' } } },
  get_annotations: {
    annotations: [
      { text: 'Emergy is memory.', comment: 'Key claim', pageLabel: '7' },
      { text: '', comment: 'Only mine', pageLabel: '' },
    ],
  },
  get_fulltext: {
    parts: [
      { page: 3, text: 'Emergy is energy memory.' },
      { page: null, text: 'No page.' },
    ],
  },
};

test('the work a key names: from the library, with its DOI and abstract', () => {
  assert.deepEqual(workFor(SOURCES, 'ODUM_1996'), {
    key: 'odum_1996',
    authors: 'Odum',
    year: '1996',
    title: 'Environmental Accounting',
    doi: '10.1000/odum',
    abstract: 'Emergy accounts.',
  });
  assert.equal(workFor(SOURCES, 'site')?.doi, '10.1000/site');
  assert.equal(workFor(SOURCES, 'plain')?.doi, '');
  assert.equal(workFor(SOURCES, 'nobody'), null);
});

test('evidence from Zotero: annotations, passages on the claim, the abstract', async () => {
  const z = zotero(FULL);
  const reader = new SourceReader(z.call);
  const work = workFor(SOURCES, 'odum_1996')!;
  const e = await reader.read(work, 'Emergy is memory');
  assert.equal(e.basis, 'text');
  assert.equal(e.abstract, 'From Zotero.');
  assert.deepEqual(e.annotations, [
    { text: 'Emergy is memory.', comment: 'Key claim', page: '7' },
    { text: '', comment: 'Only mine', page: '' },
  ]);
  assert.deepEqual(e.passages, [
    { text: 'Emergy is energy memory.', page: 3 },
    { text: 'No page.', page: null },
  ]);
  assert.deepEqual(
    z.calls.map((c) => c.name),
    ['search_items', 'get_item', 'get_annotations', 'get_fulltext']
  );
  assert.equal(z.calls[0].args.query, 'Environmental Accounting');
  assert.equal(z.calls[3].args.query, 'Emergy is memory');
  // The item and its marks are looked up once, however often it is cited.
  await reader.read(work, 'Another claim');
  assert.deepEqual(
    z.calls.slice(4).map((c) => c.name),
    ['get_fulltext']
  );
});

test('without text: the annotations, else the abstract, else nothing', async () => {
  const work = workFor(SOURCES, 'odum_1996')!;
  const read = (more: object) =>
    new SourceReader(zotero({ ...FULL, ...more }).call).read(work, 'x');
  const noText = { get_fulltext: 'ABCD2345 has no text Zotero can read' };
  assert.equal((await read(noText)).basis, 'annotations');
  const noMarks = { ...noText, get_annotations: { annotations: [] } };
  assert.equal((await read(noMarks)).basis, 'abstract');
  const bare = workFor(SOURCES, 'plain')!;
  const e = await new SourceReader(
    zotero({ search_items: { items: [] } }).call
  ).read(bare, 'x');
  assert.equal(e.basis, 'none');
});

test('found by citation key too; a different work with a similar name is not used', async () => {
  const work = workFor(SOURCES, 'plain')!;
  const z = zotero({
    ...FULL,
    search_items: {
      items: [{ key: 'KEYS2345', title: 'Renamed', citationKey: 'Plain' }],
    },
  });
  await new SourceReader(z.call).read(work, 'x');
  assert.equal(z.calls[1].args.key, 'KEYS2345');
  const none = zotero({
    ...FULL,
    search_items: { items: [{ key: 'X', title: 'No DOI, volume 2' }] },
  });
  await new SourceReader(none.call).read(work, 'x');
  // Tried by title, then by author and year.
  assert.deepEqual(
    none.calls.map((c) => c.name),
    ['search_items', 'search_items']
  );
});

test('Zotero not answering: said once, and not asked again; the library’s abstract still serves', async () => {
  const z = zotero({ search_items: 'Zotero isn’t connected.' });
  const reader = new SourceReader(z.call);
  const work = workFor(SOURCES, 'odum_1996')!;
  const e = await reader.read(work, 'x');
  assert.equal(e.basis, 'abstract');
  assert.equal(e.abstract, 'Emergy accounts.');
  assert.equal(reader.problem, 'Zotero isn’t connected.');
  await reader.read(workFor(SOURCES, 'plain')!, 'x');
  assert.equal(z.calls.length, 1);
});

test('an outdated plugin: its message is kept, and the abstract used', async () => {
  const z = zotero({
    ...FULL,
    get_annotations: 'Update the LaTeX Emulator plugin.',
    get_fulltext: 'Update the LaTeX Emulator plugin.',
  });
  const reader = new SourceReader(z.call);
  const e = await reader.read(workFor(SOURCES, 'odum_1996')!, 'x');
  assert.equal(e.basis, 'abstract');
  assert.match(reader.problem, /Update/);
});
