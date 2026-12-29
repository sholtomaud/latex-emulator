import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PaperFinder } from './finder.ts';
import type { FinderDeps } from './finder.ts';

const works = {
  results: [
    { title: 'Light and growth', doi: 'https://doi.org/10.1000/a' },
    { title: 'Rocks and light', doi: 'https://doi.org/10.1000/b' },
    { title: 'Growth of light industry', doi: 'https://doi.org/10.1000/c' },
  ],
};
const make = (over: Partial<FinderDeps> = {}) => {
  const asked: string[] = [];
  const added: string[] = [];
  const finder = new PaperFinder({
    fetch: async (url) =>
      new Response(
        JSON.stringify(
          url.includes('openalex')
            ? works
            : { data: [], message: { items: [] } }
        )
      ),
    model: () => 'Some model',
    ask: async (system, message) => {
      asked.push(message);
      return system.includes('"queries"')
        ? '{"queries":["plant growth light"]}'
        : '{"papers":[{"n":1,"relevance":20,"why":"No."},{"n":2,"relevance":90,"why":"Yes."}]}';
    },
    keys: () => ({}),
    add: async (p) => {
      added.push(p.doi);
      return '';
    },
    addToZotero: async (p) => {
      added.push(`Zotero ${p.doi}`);
      return { ok: true, existed: p.doi === '10.1000/b' };
    },
    ...over,
  });
  return { finder, asked, added };
};

describe('PaperFinder', () => {
  test('without the model: ranked by the question’s words', async () => {
    const { finder, asked } = make();
    await finder.search('Does light help growth?', false);
    const s = finder.store.getState();
    assert.deepEqual(asked, []);
    assert.equal(s.running, false);
    assert.equal(s.results[0].paper.doi, '10.1000/a');
    assert.equal(
      s.status,
      '3 papers found, ranked by the words of your question.'
    );
  });
  test('with it: searched for, screened, with a reason; the rest below', async () => {
    const { finder, asked } = make();
    await finder.search('Does light help growth?', true);
    const s = finder.store.getState();
    assert.equal(asked.length, 2);
    assert.deepEqual(
      s.results.map((r) => [r.relevance, r.why, r.short]),
      [
        [90, 'Yes.', true],
        [20, 'No.', false],
        [s.results[2].relevance, '', false],
      ]
    );
    assert.equal(s.status, '1 of the 3 papers found looks worth reading.');
  });
  test('a model that fails still leaves the ranked papers, and says so', async () => {
    const { finder } = make({
      ask: async () => {
        throw new Error('No credit.');
      },
    });
    await finder.search('light', true);
    const s = finder.store.getState();
    assert.equal(s.results.length, 3);
    assert.ok(s.results.every((r) => r.short));
    assert.match(
      s.status,
      /ranked by the words.*Some model couldn’t screen them: No credit\.$/
    );
  });
  test('nothing found, nothing asked, no index reached', async () => {
    const none = make({ fetch: async () => new Response('{}') }).finder;
    await none.search('zzz', true);
    assert.equal(
      none.store.getState().status,
      'No papers found. Try other words.'
    );
    await none.search('   ', true);
    assert.equal(none.store.getState().status, 'Type a question first.');
    const off = make({
      fetch: async () => {
        throw new TypeError('x');
      },
    }).finder;
    await off.search('light', false);
    assert.match(
      off.store.getState().status,
      /^No index answered\. OpenAlex couldn’t be reached/
    );
  });
  test('stopping ends it; a new search replaces the last', async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    let first = true;
    const { finder } = make({
      fetch: async (url) => {
        if (first) await held;
        return new Response(
          JSON.stringify(url.includes('openalex') ? works : {})
        );
      },
    });
    const one = finder.search('light', false);
    assert.equal(finder.store.getState().running, true);
    finder.stop();
    assert.equal(finder.store.getState().status, 'Stopped.');
    assert.equal(finder.store.getState().running, false);
    first = false;
    await finder.search('growth', false);
    const before = finder.store.getState();
    release();
    await one;
    assert.deepEqual(finder.store.getState(), before);
  });
  test('Add: once at a time, and a failure can be tried again', async () => {
    let problem = 'doi.org has no record of it.';
    let calls = 0;
    const { finder } = make({
      add: async () => {
        calls++;
        return problem;
      },
    });
    await finder.search('light', false);
    const p = finder.store.getState().results[0].paper;
    const adding = finder.add(p, false);
    assert.equal(finder.store.getState().adding, p);
    await finder.add(p, false);
    await adding;
    assert.equal(calls, 1);
    assert.equal(finder.store.getState().adding, null);
    assert.equal(finder.store.getState().status, problem);
    problem = '';
    await finder.add(p, false);
    assert.equal(calls, 2);
  });
  test('Add puts a paper in Zotero too when asked, and says so', async () => {
    const { finder, added } = make();
    await finder.search('light', false);
    const [a, b] = ['10.1000/a', '10.1000/b'].map(
      (doi) =>
        finder.store.getState().results.find((r) => r.paper.doi === doi)!.paper
    );
    await finder.add(a, false);
    assert.deepEqual(added, ['10.1000/a']);
    assert.deepEqual(finder.store.getState().inZotero, []);
    await finder.add(b, true);
    assert.deepEqual(added.slice(1), ['10.1000/b', 'Zotero 10.1000/b']);
    assert.equal(
      finder.store.getState().status,
      '“Rocks and light” was already in Zotero.'
    );
    await finder.addToZotero(a);
    const s = finder.store.getState();
    assert.equal(added.at(-1), 'Zotero 10.1000/a');
    assert.equal(s.status, 'Added “Light and growth” to Zotero.');
    assert.deepEqual(s.inZotero, [b, a]);
    assert.equal(s.adding, null);
  });
  test('Zotero’s refusal is told; a paper the library refused isn’t sent to it', async () => {
    const refused = make({
      addToZotero: async () => ({ ok: false, message: 'Not connected.' }),
    }).finder;
    await refused.search('light', false);
    const { paper } = refused.store.getState().results[0];
    await refused.add(paper, true);
    assert.equal(
      refused.store.getState().status,
      'Not added to Zotero: Not connected.'
    );
    assert.deepEqual(refused.store.getState().inZotero, []);

    const { finder, added } = make({ add: async () => 'No record.' });
    await finder.search('light', false);
    await finder.add(finder.store.getState().results[0].paper, true);
    assert.equal(finder.store.getState().status, 'No record.');
    assert.deepEqual(added, []);
  });
});
