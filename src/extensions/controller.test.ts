import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { TextEdit } from '../changes/changes.ts';
import { zip } from '../util/zip.ts';
import { makeTable, NOTATION_TABLE } from './builtin/notation-table.ts';
import { ExtensionsController, MemoryExtensions } from './controller.ts';
import type { ExtensionsDeps, Runner, Shipped } from './controller.ts';
import type { ExtensionManifest } from './manifest.ts';
import type { Kind } from './protocol.ts';
import { withTools } from './tools.ts';

const SOURCE = 'Some extraordinarily long words, $x$ and \\emph{more}.\n';
const manifest = (more: object = {}) => ({
  id: 'words',
  name: 'Words',
  version: '1.0.0',
  api: '1.0',
  publisher: 'A society',
  description: 'Finds long words.',
  permissions: { document: 'read' },
  checkers: [{ id: 'long', title: 'Long words' }],
  commands: [{ id: 'count', title: 'Count words' }],
  tools: [
    {
      name: 'count',
      description: 'Count.',
      input: { type: 'object', properties: { least: { type: 'integer' } } },
    },
  ],
  packs: [
    { id: 'pack', name: 'Pack', group: 'Journals', upload: 'By e-mail.' },
  ],
  styles: [{ name: 'Society' }],
  ...more,
});
const file = (json: unknown, code: string | null = 'code', folder = '') => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  return zip([
    { path: `${folder}manifest.json`, bytes: bytes(JSON.stringify(json)) },
    ...(code === null
      ? []
      : [{ path: `${folder}main.js`, bytes: bytes(code) }]),
  ]);
};

type Answer = (kind: Kind, name: string, input: unknown) => unknown;

function setUp(o: { answer?: Answer; shipped?: Shipped[] } = {}) {
  const store = new MemoryExtensions();
  const log: string[] = [];
  const edits: TextEdit[][] = [];
  let problem = (_message: string) => {};
  const deps: ExtensionsDeps = {
    store,
    shipped: o.shipped ?? [],
    start(m: ExtensionManifest, code, report): Runner {
      log.push(`start ${m.id} ${code}`);
      problem = report;
      return {
        ready: Promise.resolve({
          checker: ['long'],
          command: ['count'],
          tool: ['count'],
        }),
        run: async (kind, name, input) => o.answer?.(kind, name, input),
        close: () => log.push(`close ${m.id}`),
      };
    },
    document: () => ({ name: 'Paper', source: SOURCE }),
    edit: async (_m, source, made) => {
      assert.equal(source, SOURCE);
      edits.push(made);
      return '';
    },
  };
  const make = () => new ExtensionsController(deps);
  return {
    x: make(),
    make,
    store,
    log,
    edits,
    fail: (message: string) => problem(message),
  };
}
const status = (x: ExtensionsController) => x.store.getState().status;

async function added(o: Parameters<typeof setUp>[0] = {}, json = manifest()) {
  const all = setUp(o);
  await all.x.open(await file(json));
  await all.x.add();
  return all;
}

describe('adding an extension', () => {
  test('waits for the author to agree, then stays', async () => {
    const { x, make } = setUp();
    await x.open(await file(manifest(), 'code', 'words/'));
    assert.equal(x.store.getState().pending?.manifest.name, 'Words');
    assert.deepEqual(x.active(), []);
    x.cancel();
    await x.add();
    assert.deepEqual(x.active(), []);

    await x.open(await file(manifest()));
    await x.add();
    assert.equal(status(x), 'Added Words 1.0.0.');
    assert.equal(x.active().length, 1);
    assert.equal(x.packs()[0].id, 'words/pack');
    assert.equal(x.styles()[0].name, 'Society');

    const later = make();
    await later.load();
    assert.equal(later.active()[0].id, 'words');
    assert.equal(await later.source('words'), 'code');
    assert.equal(await later.source('nothing'), '');
  });

  test('a new version replaces the old one, and says if it asks for more', async () => {
    const { x, log } = await added();
    await x.command('words', 'count');
    await x.open(
      await file(
        manifest({ version: '1.1.0', permissions: { document: 'propose' } })
      )
    );
    const { pending } = x.store.getState();
    assert.equal(pending?.replaces?.version, '1.0.0');
    assert.equal(pending?.asksForMore, true);
    await x.add();
    assert.equal(status(x), 'Updated to Words 1.1.0.');
    assert.equal(x.store.getState().extensions.length, 1);
    await new Promise((r) => setTimeout(r));
    assert.deepEqual(log, ['start words code', 'close words']);
    await x.open(await file(manifest()));
    await x.add();
    assert.equal(status(x), 'Went back to Words 1.0.0.');
  });

  test('says why a file can’t be added', async () => {
    const { x } = setUp({ shipped: [NOTATION_TABLE] });
    const says = async (bytes: Uint8Array, message: RegExp) => {
      await x.open(bytes);
      assert.match(status(x), message);
      assert.equal(x.store.getState().pending, null);
    };
    await says(new Uint8Array(3), /not a zip/);
    await says(await zip([]), /no manifest\.json/);
    await says(
      await zip([{ path: 'manifest.json', bytes: new Uint8Array([1]) }]),
      /isn’t JSON/
    );
    await says(await file(manifest(), null), /main\.js is missing/);
    await says(await file(manifest({ api: '9.0' })), /newer version/);
    await says(await file(manifest({ id: 'notation-table' })), /id of its own/);
    await says(new Uint8Array(5_000_001), /larger than 5 MB/);
  });

  test('removed, or switched off, it is gone from every list', async () => {
    const { x, make, store } = await added();
    await x.enable('words', false);
    assert.deepEqual(x.active(), []);
    assert.deepEqual(x.packs(), []);
    assert.equal(await x.command('words', 'count'), 'This extension isn’t on.');
    const later = make();
    await later.load();
    assert.equal(later.find('words')?.enabled, false);
    await later.enable('words', true);
    assert.ok((await store.all())[0].file);
    await later.remove('words');
    assert.deepEqual(await store.all(), []);
    await later.remove('words');
    await later.enable('words', true);
    assert.deepEqual(await store.all(), []);
  });

  test('one kept from a time the app understood it is left out', async () => {
    const { x, store } = setUp();
    await store.put({
      id: 'old',
      enabled: true,
      file: { json: { id: 'old' }, code: '' },
    });
    await x.load();
    assert.deepEqual(x.store.getState().extensions, []);
  });
});

describe('those that ship', () => {
  test('are on until switched off, and can’t be removed', async () => {
    const { x, make } = setUp({ shipped: [NOTATION_TABLE] });
    assert.equal(x.active()[0].id, 'notation-table');
    await x.remove('notation-table');
    await x.enable('notation-table', false);
    const later = make();
    assert.equal(later.active().length, 1);
    await later.load();
    assert.equal(later.active().length, 0);
  });

  test('a pack of theirs keeps its id; a broken one is left out', (t) => {
    const said = t.mock.method(console, 'error', () => {});
    const { x } = setUp({
      shipped: [
        { json: manifest(), code: async () => '' },
        { json: {}, code: async () => '' },
      ],
    });
    assert.equal(x.packs()[0].id, 'pack');
    assert.equal(x.active().length, 1);
    assert.equal(said.mock.callCount(), 1);
  });

  test('the notation table is a command that answers with its edit', async () => {
    const { x } = setUp({ shipped: [NOTATION_TABLE] });
    assert.match(
      await x.command('notation-table', 'insert'),
      /doesn’t say what any symbol is/
    );
    const source =
      'Here $m$ denotes the mass.\n\\begin{equation}\nm = \\beta\n\\end{equation}\n';
    const made = makeTable({ name: '', source });
    assert.equal(
      made.message,
      'The notation table has 1 symbol. The text never explains $\\beta$.'
    );
    const [{ start, end, text }] = made.edits;
    const after = source.slice(0, start) + text + source.slice(end);
    assert.equal(
      makeTable({ name: '', source: after }).message,
      'The notation table is up to date.'
    );
    assert.equal(makeTable(null).message, 'No document is open.');
  });
});

describe('running an extension', () => {
  test('a checker reads the prose, and its findings are diagnostics', async () => {
    const { x, log } = await added({
      answer: (_k, _n, input) => {
        const { prose } = input as { prose: { start: number; text: string }[] };
        return prose.flatMap((p) => {
          const at = p.text.indexOf('extraordinarily');
          if (at < 0) return [];
          const start = p.start + at;
          return [{ start, end: start + 15, message: 'Long.' }];
        });
      },
    });
    const document = { name: 'Paper', source: SOURCE };
    const [d] = await x.check(document);
    assert.equal(SOURCE.slice(d.range.start, d.range.end), 'extraordinarily');
    assert.equal(d.code, 'extension/words/long');
    assert.equal(d.message, 'Long. (Words)');
    await x.check(document);
    assert.equal(log.length, 1);
    await x.enable('words', false);
    assert.deepEqual(await x.check(document), []);
  });

  test('a command’s message is shown and its edits are made', async () => {
    let answer: unknown = '12 words.';
    const { x, edits } = await added({ answer: () => answer });
    const run = () => x.command('words', 'count');
    assert.equal(await run(), '12 words.');
    answer = undefined;
    assert.equal(await run(), 'Done.');
    answer = {
      edits: [{ start: 0, end: 4, text: 'Many' }],
      message: 'Better.',
    };
    assert.equal(await run(), 'Better.');
    assert.deepEqual(edits, [[{ start: 0, end: 4, text: 'Many' }]]);
    answer = { edits: [{ start: 0, end: 9999, text: '' }] };
    assert.match(await run(), /don’t fit/);
    assert.equal(edits.length, 1);
  });

  test('one that fails is stopped, says why, and can be started again', async () => {
    const { x, fail, log } = await added({ answer: () => [] });
    await x.command('words', 'count');
    fail('It didn’t answer within 60 s.');
    assert.deepEqual(x.active(), []);
    assert.match(x.find('words')!.problem, /didn’t answer/);
    await x.enable('words', true);
    assert.equal(x.active().length, 1);
    await x.command('words', 'count');
    assert.equal(log.filter((l) => l.startsWith('start')).length, 2);
  });

  test('a part its code lacks is an error, not a hang', async () => {
    const { x } = await added(
      {},
      manifest({ commands: [{ id: 'gone', title: 'Gone' }] })
    );
    assert.match(await x.command('words', 'gone'), /no command “gone”/);
    const checker = manifest({ checkers: [{ id: 'gone', title: 'Gone' }] });
    const other = await added({}, checker);
    assert.deepEqual(await other.x.check({ name: '', source: SOURCE }), []);
  });
});

describe('tools for the model', () => {
  const own = {
    definitions: () => [{ name: 'mine', description: '', parameters: {} }],
    run: async () => ({ content: 'own' }),
  };
  const call = (name: string, input: Record<string, unknown> = {}) => ({
    id: '1',
    name,
    input,
  });

  test('beside the assistant’s own, checked and answered as text', async () => {
    let answer: () => unknown = () => ({ words: 7 });
    const { x } = await added({ answer: () => answer() });
    const tools = withTools(own, x, () => true);
    assert.deepEqual(
      tools.definitions().map((d) => d.name),
      ['mine', 'x_words_count']
    );
    assert.equal((await tools.run(call('mine'))).content, 'own');
    const run = (input = {}) => tools.run(call('x_words_count', input));
    assert.equal((await run()).content, '{"words":7}');
    answer = () => 'Seven.';
    assert.equal((await run()).content, 'Seven.');
    answer = () => undefined;
    assert.equal((await run()).content, 'Done.');
    assert.equal((await run({ least: 'two' })).isError, true);
    answer = () => {
      throw new Error('No words.');
    };
    assert.match((await run()).content, /That failed: No words/);
  });

  test('one that reads the document has none where the assistant may not', async () => {
    const { x } = await added();
    const tools = withTools(own, x, () => false);
    assert.equal(tools.definitions().length, 1);
    assert.equal((await tools.run(call('x_words_count'))).content, 'own');
    const blind = await added(
      { answer: () => 'ok' },
      manifest({ permissions: {}, checkers: [] })
    );
    const some = withTools(own, blind.x, () => false);
    assert.equal(some.definitions().length, 2);
    assert.equal((await some.run(call('x_words_count'))).content, 'ok');
  });
});
