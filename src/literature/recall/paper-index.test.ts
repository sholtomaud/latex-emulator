import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryIndex, PaperIndexer } from './paper-index.ts';
import type { IndexerDeps } from './paper-index.ts';

const LIB = {
  refs: `@article{light_2001, title={Light}, author={Lee, A.}, year=2001, doi={10.1000/l}}
@article{rock_1999, title={Rocks}, author={Kim, B.}, year=1999, abstract={Rocks do not grow.}}
@article{bare_1990, title={Bare}, author={Poe, C.}, year=1990}`,
};

const make = (over: Partial<IndexerDeps> = {}) => {
  const calls: [string, Record<string, unknown>][] = [];
  let sources: Record<string, string> = LIB;
  let server = '';
  const store = new MemoryIndex();
  const indexer = new PaperIndexer({
    store: async () => store,
    sources: () => sources,
    server: () => server,
    fetch: async (_, init) => {
      const { input } = JSON.parse(String(init.body)) as { input: string[] };
      return new Response(
        JSON.stringify({
          data: input.map((t, index) => ({
            index,
            embedding: /plant|photosynthesis/i.test(t) ? [1, 0] : [0, 1],
          })),
        })
      );
    },
    zotero: async (name, args) => {
      calls.push([name, args]);
      if (name === 'search_items')
        return {
          ok: true,
          result: {
            items:
              args.query === 'Light'
                ? [{ key: 'Z1', title: 'Light', citationKey: '' }]
                : [],
          },
        };
      if (name === 'get_fulltext')
        return args.offset
          ? {
              ok: true,
              result: {
                parts: [{ text: 'The end.', page: 2 }],
                nextOffset: null,
              },
            }
          : {
              ok: true,
              result: {
                parts: [{ text: 'Plants need it.', page: 1 }],
                nextOffset: 15,
              },
            };
      return { ok: true, result: { item: { fields: {} } } };
    },
    ...over,
  });
  return {
    indexer,
    store,
    calls,
    setSources: (s: Record<string, string>) => (sources = s),
    setServer: (s: string) => (server = s),
  };
};

describe('PaperIndexer', () => {
  test('reads each paper’s text from Zotero to its end, else its abstract', async () => {
    const { indexer, store } = make();
    await indexer.build();
    const all = await store.all();
    assert.deepEqual(
      all.map((p) => [p.key, p.basis, p.passages.map((x) => [x.text, x.page])]),
      [
        [
          'light_2001',
          'text',
          [
            ['Plants need it.', 1],
            ['The end.', 2],
          ],
        ],
        ['rock_1999', 'abstract', [['Rocks do not grow.', null]]],
      ]
    );
    assert.equal(
      indexer.store.getState().status,
      '2 papers indexed: 1 with its full text, 1 with its abstract only. 1 has neither.'
    );
    assert.equal(indexer.store.getState().running, false);
    const hits = await indexer.recall('what do plants need');
    assert.equal(hits[0].key, 'light_2001');
    assert.equal(hits[0].page, 1);
  });
  test('a second run reads only what it lacks; a removed entry goes', async () => {
    const { indexer, store, calls, setSources } = make();
    await indexer.build();
    calls.length = 0;
    setSources({ refs: LIB.refs.slice(LIB.refs.indexOf('@article{rock')) });
    // Out of the library: not recalled, though it is still in the store.
    assert.deepEqual(await indexer.recall('plants'), []);
    await indexer.build();
    assert.deepEqual(
      (await store.all()).map((p) => p.key),
      ['rock_1999']
    );
    assert.ok(calls.every(([, a]) => a.key !== 'Z1'));
  });
  test('no Zotero: abstracts still, and it says why there is no text', async () => {
    const { indexer } = make({
      zotero: async () => ({ ok: false, message: 'Zotero isn’t connected.' }),
    });
    await indexer.build();
    assert.equal(
      indexer.store.getState().status,
      '1 paper indexed: 1 with its abstract only. 2 have neither. Zotero isn’t connected.'
    );
  });
  test('a paper added from Find papers keeps its abstract, with no request', async () => {
    const { indexer, calls } = make();
    await indexer.remember('light_2001', 'Light feeds plants.');
    await indexer.remember('light_2001', '');
    assert.deepEqual(calls, []);
    assert.equal(
      (await indexer.recall('feeds'))[0].text,
      'Light feeds plants.'
    );
    // Building later replaces the abstract with the text.
    await indexer.build();
    assert.equal((await indexer.recall('plants'))[0].page, 1);
  });
  test('with a local embedding server, meaning counts too', async () => {
    const { indexer, setServer, store } = make();
    await indexer.build();
    assert.deepEqual(await indexer.recall('photosynthesis'), []);
    setServer('http://localhost:8081/v1');
    // The text is not read again, only embedded.
    await indexer.build();
    assert.ok(
      (await store.all()).every((p) => p.vectors?.length === p.passages.length)
    );
    assert.equal(
      (await indexer.recall('photosynthesis'))[0].text,
      'Plants need it.'
    );
  });
  test('a server that fails: words only, and it says so', async () => {
    const { indexer, setServer } = make({
      fetch: async () => {
        throw new TypeError('x');
      },
    });
    setServer('http://localhost:8081/v1');
    await indexer.build();
    assert.match(
      indexer.store.getState().status,
      /^2 papers indexed.*couldn’t be reached/
    );
    assert.equal((await indexer.recall('plants'))[0].key, 'light_2001');
  });
  test('stopping keeps what is done; another library entry of the same key is another paper', async () => {
    const { indexer, store, setSources } = make();
    const building = indexer.build();
    indexer.stop();
    await building;
    assert.match(indexer.store.getState().status, /^Stopped/);
    await indexer.build();
    setSources({ refs: LIB.refs.replace('title={Rocks}', 'title={Stones}') });
    assert.deepEqual(await indexer.recall('rocks grow'), []);
    await indexer.build();
    assert.equal(
      (await store.all()).find((p) => p.key === 'rock_1999')?.title,
      'Stones'
    );
  });
  test('an empty library, and a store that breaks', async () => {
    const { indexer, setSources } = make();
    setSources({});
    await indexer.build();
    assert.equal(
      indexer.store.getState().status,
      'Your library has no papers yet.'
    );
    const broken = make({
      store: async () => {
        throw new Error('Quota exceeded');
      },
    }).indexer;
    await broken.build();
    assert.equal(broken.store.getState().status, 'Stopped: Quota exceeded.');
    assert.equal(broken.store.getState().running, false);
  });
});
