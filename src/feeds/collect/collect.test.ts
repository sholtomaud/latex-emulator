import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Feed, Opportunity } from '../feed.ts';
import { askJson, collectFeed, shorten } from './collect.ts';
import type { Collecting, Found, Source } from './collect.ts';
import { kindOf } from './kind.ts';

const found = (id: string, closes = ''): Found => ({
  id,
  kind: 'grant',
  title: `Call ${id}`,
  summary: '',
  funder: '',
  country: '',
  url: 'https://example.org/',
  opens: '',
  closes,
  forecast: false,
  amount: '',
  eligibility: [],
});
const source = (id: string, collect: Source['collect']): Source => ({
  id,
  name: id.toUpperCase(),
  url: 'https://example.org/',
  licence: 'CC0',
  collect,
});
const now = new Date('2027-01-10T03:00:00Z');
const options = { fetch, pause: async () => {}, now };
const feed = (items: Opportunity[], collected: string): Feed => ({
  version: 1,
  collected,
  sources: [
    { ...source('a', async () => []), collected, problem: '' },
  ] as unknown as Feed['sources'],
  items,
});

describe('collectFeed', () => {
  test('joins the sources, soonest deadline first, without what has closed', async () => {
    const out = await collectFeed(
      [
        source('a', async () => [
          found('a:1'),
          found('a:2', '2027-03-01'),
          found('a:3', '2027-01-09'),
          found('a:2', '2027-03-01'),
        ]),
        source('b', async () => [found('b:1', '2027-02-01')]),
      ],
      null,
      options
    );
    assert.deepEqual(
      out.items.map((o) => o.id),
      ['b:1', 'a:2', 'a:1']
    );
    assert.deepEqual(
      new Set(out.items.map((o) => o.added)),
      new Set(['2027-01-10'])
    );
    assert.deepEqual(out.sources[0], {
      id: 'a',
      name: 'A',
      url: 'https://example.org/',
      licence: 'CC0',
      collected: now.toISOString(),
      problem: '',
    });
  });

  test('remembers when an entry was first seen, and tells the source what it had', async () => {
    const before = feed(
      [{ ...found('a:1'), added: '2027-01-02' }],
      '2027-01-09T03:00:00Z'
    );
    let run: Collecting | undefined;
    const out = await collectFeed(
      [
        source('a', async (r) => {
          run = r;
          return [found('a:1'), found('a:2')];
        }),
      ],
      before,
      options
    );
    assert.deepEqual(
      out.items.map((o) => o.added),
      ['2027-01-02', '2027-01-10']
    );
    assert.equal(run?.since, '2027-01-09T03:00:00Z');
    assert.deepEqual(run?.previous, before.items);
  });

  test('a source that fails, or gives nothing, keeps its open entries and says why', async () => {
    const before = feed(
      [
        { ...found('a:1'), added: '2027-01-02' },
        { ...found('a:2', '2027-01-09'), added: '2027-01-02' },
      ],
      '2027-01-08T03:00:00Z'
    );
    for (const [collect, problem] of [
      [() => Promise.reject(new Error('answered 503')), 'answered 503'],
      [() => Promise.reject('gone'), 'gone'],
      [async () => [], 'gave no entries'],
    ] as [Source['collect'], string][]) {
      const out = await collectFeed([source('a', collect)], before, options);
      assert.deepEqual(
        out.items.map((o) => o.id),
        ['a:1']
      );
      assert.equal(out.sources[0].problem, problem);
      assert.equal(out.sources[0].collected, '2027-01-08T03:00:00Z');
    }
  });

  test('a source read within the day isn’t asked again', async () => {
    const before = feed(
      [{ ...found('a:1'), added: '2027-01-02' }],
      '2027-01-09T20:00:00Z'
    );
    const out = await collectFeed(
      [source('a', () => assert.fail('asked'))],
      before,
      options
    );
    assert.deepEqual(out.items, before.items);
    assert.equal(out.sources[0].collected, '2027-01-09T20:00:00Z');
  });
});

describe('askJson', () => {
  const run = (answers: Response[]) => {
    const waits: number[] = [];
    const collecting = {
      fetch: async () => answers.shift()!,
      pause: async (ms: number) => void waits.push(ms),
    } as unknown as Collecting;
    return { waits, ask: () => askJson(collecting, 'https://example.org/') };
  };
  const busy = (after?: string) =>
    new Response('', {
      status: 429,
      headers: after ? { 'retry-after': after } : {},
    });

  test('fails with the status and what was said', async () => {
    const { ask } = run([new Response('<p>Bad query</p>', { status: 400 })]);
    await assert.rejects(ask(), /^Error: answered 400 Bad query$/);
  });

  test('waits as long as a busy source asks, within reason', async () => {
    const { ask, waits } = run([busy('5'), busy(), Response.json({ a: 1 })]);
    assert.deepEqual(await ask(), { a: 1 });
    assert.deepEqual(waits, [5000, 10_000]);
  });

  test('gives up on one that stays busy', async () => {
    const { ask, waits } = run(Array.from({ length: 4 }, () => busy('9999')));
    await assert.rejects(ask(), /answered 429/);
    assert.deepEqual(waits, [120_000, 120_000, 120_000]);
  });
});

test('shorten cuts at a word', () => {
  assert.equal(shorten('one two three', 9), 'one two…');
  assert.equal(shorten('one two', 9), 'one two');
  assert.equal(shorten('abcdefghijkl', 10), 'abcde…');
});

test('kindOf reads a call’s title', () => {
  assert.equal(kindOf('MSCA Doctoral Networks 2027'), 'scholarship');
  assert.equal(kindOf('Postdoctoral training'), 'fellowship');
  assert.equal(kindOf('Clean Air Prize'), 'prize');
  assert.equal(kindOf('Soil research'), 'grant');
});
