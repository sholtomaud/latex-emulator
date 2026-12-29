import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PACKS } from '../submission/packs/index.ts';
import {
  asksForMore,
  compareVersions,
  incompatible,
  needsCode,
  permissionWords,
  readManifest,
} from './manifest.ts';
import { ManifestError } from './manifest-values.ts';
import { NOTATION_TABLE } from './builtin/notation-table.ts';

const BASE = {
  id: 'words',
  name: 'Words',
  version: '1.2.0',
  api: '1.0',
  publisher: 'A society',
  description: 'Counts words.',
};
const read = (more: object = {}) => readManifest({ ...BASE, ...more });
const refused = (more: object, message: RegExp) =>
  assert.throws(
    () => read(more),
    (e) => e instanceof ManifestError && message.test(e.message)
  );

describe('an extension’s manifest', () => {
  test('the least one says: it asks for nothing and adds nothing', () => {
    const m = read();
    assert.deepEqual(m.permissions, { document: 'none', library: 'none' });
    assert.equal(needsCode(m), false);
    assert.deepEqual(permissionWords(m), [
      'Nothing in your documents or library.',
    ]);
  });

  test('everything it can add', () => {
    const m = read({
      permissions: { document: 'propose', library: 'read' },
      checkers: [{ id: 'long', title: 'Long words' }],
      commands: [{ id: 'count', title: 'Count', panel: 'checks' }],
      views: [
        { id: 'list', title: 'List', element: 'word-list', icon: 'M4 5h16' },
      ],
      tools: [
        {
          name: 'count_words',
          description: 'Count them.',
          input: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['all', 'long'], maxLength: 9 },
              least: { type: 'integer', minimum: 1, description: 'Letters.' },
              exact: { type: 'boolean' },
              in: { type: 'array', items: { type: 'string' } },
            },
            required: ['kind', 'nothing'],
          },
        },
        { name: 'plain', description: 'Takes nothing.' },
      ],
      styles: [{ name: 'Society style', sentenceWords: 30 }],
    });
    assert.equal(needsCode(m), true);
    assert.equal(m.commands[0].panel, 'checks');
    assert.equal(m.views[0].element, 'word-list');
    assert.equal(m.styles[0].sentenceWords, 30);
    const { input } = m.tools[0];
    assert.deepEqual(input.required, ['kind']);
    assert.equal(input.additionalProperties, false);
    assert.deepEqual(input.properties.in, {
      type: 'array',
      items: { type: 'string' },
    });
    assert.equal(permissionWords(m).length, 3);
  });

  test('says what is wrong with one', () => {
    assert.throws(() => readManifest([]), /must be an object/);
    refused({ id: 'My Ext' }, /^id must be lower-case/);
    refused({ name: ' ' }, /name is missing/);
    refused({ name: 'x'.repeat(61) }, /at most 60/);
    refused({ publisher: 3 }, /publisher must be text/);
    refused({ version: '1.0' }, /like 1\.0\.0/);
    refused({ permissions: { document: 'all' } }, /none, read, propose, edit/);
    refused({ checkers: {} }, /must be a list/);
    refused({ checkers: Array(51).fill({}) }, /at most 50/);
    refused({ checkers: [{ id: 'a', title: 'A' }] }, /reads the document/);
    const twice = { id: 'a', title: 'A' };
    refused({ commands: [twice, twice] }, /commands has “a” twice/);
    const view = { id: 'v', title: 'V', element: 'v-v' };
    refused({ views: [{ ...view, element: 'div' }] }, /custom element/);
    refused({ views: [{ ...view, icon: 'M0 0"/><script>' }] }, /path data/);
    refused({ styles: [{}] }, /styles\[0\] needs a name/);
  });

  test('a tool’s schema has only what is checked, and no patterns', () => {
    const tool = (input: unknown) => ({
      tools: [{ name: 't', description: 'T.', input }],
    });
    refused(tool({ type: 'string' }), /input\.type must be object/);
    refused(
      tool({ type: 'object', properties: { a: { type: 'number' } } }),
      /a\.type must be string/
    );
    refused(
      tool({ type: 'object', properties: { 'a b': { type: 'string' } } }),
      /argument’s name/
    );
    let deep: object = { type: 'string' };
    for (let i = 0; i < 8; i++) deep = { type: 'array', items: deep };
    refused(tool({ type: 'object', properties: { deep } }), /too deeply/);
    const m = read(
      tool({
        type: 'object',
        properties: { a: { type: 'string', pattern: '(a+)+$' } },
      })
    );
    assert.deepEqual(m.tools[0].input.properties.a, { type: 'string' });
  });

  test('which versions of the app can run it', () => {
    assert.equal(incompatible({ api: '1.0' }, '1.2'), '');
    assert.match(incompatible({ api: '1.3' }, '1.2'), /newer version/);
    assert.match(incompatible({ api: '2.0' }, '1.2'), /newer version/);
    assert.match(incompatible({ api: '1.0' }, '2.0'), /older version/);
  });

  test('versions in order, and an update that asks for more', () => {
    assert.ok(compareVersions('1.9.0', '1.10.0') < 0);
    assert.ok(compareVersions('2.0.0', '1.10.0') > 0);
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
    const reads = read({ permissions: { document: 'read' } });
    assert.equal(asksForMore(read(), reads), true);
    assert.equal(asksForMore(reads, read()), false);
    const tools = read({ tools: [{ name: 't', description: 'T.' }] });
    assert.equal(asksForMore(read(), tools), true);
  });
});

describe('a submission pack in a manifest', () => {
  const PACK = {
    id: 'annals',
    name: 'Annals',
    group: 'Journals',
    upload: 'By e-mail.',
  };
  const pack = (more: object) =>
    read({ packs: [{ ...PACK, ...more }] }).packs[0];

  test('is a pack like the app’s own, with titles as plain text', () => {
    const p = pack({
      url: 'https://annals.example/authors',
      read: 'December 2026',
      style: {
        package: 'annals2027',
        earlier: ['annals2026'],
        reveals: ['final'],
        hides: 'blind',
      },
      abstract: { maxWords: 200, over: 'error', why: 'It says so.' },
      keywords: { max: 6 },
      pages: { max: 12, free: ['Acknowledgements'] },
      figures: { minDpi: 300 },
      sections: [
        {
          name: 'Data',
          titles: ['Data (and code)', 'data availability'],
          missing: 'error',
          why: 'Asked for.',
          text: '[Where they are.]',
          maxWords: 100,
        },
      ],
      notes: ['Two reviewers.'],
      anonymous: true,
    });
    const [data] = p.sections;
    assert.ok(data.match.test('Data Availability statement'));
    assert.ok(data.match.test('Data (and code)'));
    assert.ok(!data.match.test('Metadata availability'));
    assert.ok(p.style!.family.test('annals2026'));
    assert.ok(!p.style!.family.test('annals2025'));
    assert.ok(p.pages!.free!.test('Acknowledgements'));
    assert.equal(p.coverLetter, false);
  });

  test('says what is wrong with one', () => {
    const wrong = (more: object, message: RegExp) =>
      refused({ packs: [{ ...PACK, ...more }] }, message);
    wrong({ id: 'A' }, /lower-case/);
    wrong({ group: 'Tenders' }, /Journals or Conferences or Grants/);
    wrong({ url: 'http://x.example' }, /https/);
    wrong({ pages: {} }, /pages\.max is missing/);
    wrong({ keywords: { max: -1 } }, /above 0/);
    const section = { name: 'D', titles: [], missing: 'error', why: 'W' };
    wrong({ sections: [section] }, /needs a title/);
  });
});

test('the extensions that ship are sound, and don’t repeat the app’s packs', () => {
  const shipped = [
    NOTATION_TABLE.json,
    ...fs
      .readdirSync('extensions', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const dir = `extensions/${d.name}`;
        const json = JSON.parse(
          fs.readFileSync(`${dir}/manifest.json`, 'utf8')
        );
        assert.equal(json.id, d.name);
        assert.equal(
          needsCode(readManifest(json)),
          fs.existsSync(`${dir}/main.js`)
        );
        return json;
      }),
  ].map(readManifest);
  for (const m of shipped) {
    assert.equal(incompatible(m), '');
    for (const p of m.packs) assert.ok(!PACKS.some((x) => x.id === p.id), p.id);
  }
});
