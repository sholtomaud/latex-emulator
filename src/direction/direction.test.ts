import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Feed, Opportunity } from '../feeds/feed.ts';
import { DirectionAdvisor, summaryText, yearsText } from './direction.ts';
import type { DirectionDeps, Findings } from './direction.ts';

const SOURCE =
  '\\documentclass{article}\\begin{document}We built a new sensor.\\end{document}';
const group = (key: string, name: string, count: number) => ({
  key: `https://openalex.org/${key}`,
  key_display_name: name,
  count,
});
const years = (...counts: number[]) =>
  counts.map((count, i) => ({
    key: String(2020 + i),
    key_display_name: '',
    count,
  }));

/** An OpenAlex in which the topic doubles while all research stands still. */
function openAlex(url: URL): unknown {
  const by = url.searchParams.get('group_by');
  const filter = url.searchParams.get('filter') ?? '';
  const recent = filter.includes('>2022');
  if (url.pathname === '/awards') return { group_by: years(1, 2, 3, 4, 5, 6) };
  if (url.pathname === '/sources')
    return {
      results: [
        {
          id: 'S1',
          display_name: 'Peat Letters',
          type: 'journal',
          issn: ['1234-5678'],
        },
        { id: 'S2', display_name: 'EarthArXiv', type: 'repository' },
      ],
    };
  switch (by) {
    case 'publication_year':
      return {
        group_by: url.searchParams.has('search.title_and_abstract')
          ? years(10, 10, 10, 20, 20, 20)
          : years(900, 900, 900, 900, 900, 900),
      };
    case 'primary_topic.id':
      return {
        group_by: recent
          ? [
              group('T1', 'Soils', 100),
              group('T2', 'Bogs', 60),
              group('T3', 'Rare', 2),
            ]
          : [group('T1', 'Soils', 110), group('T2', 'Bogs', 20)],
      };
    case 'primary_topic.field.id':
      return {
        group_by: [
          group('fields/1', 'Earth', 90),
          group('fields/2', 'Medicine', 30),
        ],
      };
    case 'primary_location.source.id':
      return {
        group_by: [
          group('S1', 'Peat Letters', 12),
          group('S2', 'EarthArXiv', 5),
        ],
      };
    default:
      return { group_by: [group('F1', 'NERC', 7)] };
  }
}

function setup(over: Partial<DirectionDeps> = {}) {
  const asked: URL[] = [];
  const advisor = new DirectionAdvisor({
    fetch: async (url) => {
      asked.push(new URL(url));
      return Response.json(openAlex(new URL(url)));
    },
    keys: () => ({}),
    feed: async (file): Promise<Feed> => ({
      version: 1,
      collected: '',
      sources: [],
      items: [
        { id: `${file}:1`, title: `Peat ${file}`, summary: '', closes: '' },
        { id: `${file}:2`, title: 'Peat', summary: '', closes: '2026-01-01' },
      ] as unknown as Opportunity[],
    }),
    journals: async () => new Map([['1234-5678', { weeks: 9, fee: 'no fee' }]]),
    today: () => '2026-12-29',
    ...over,
  });
  return { asked, advisor, state: () => advisor.store.getState() };
}

describe('DirectionAdvisor', () => {
  test('puts together what OpenAlex and the feeds say', async () => {
    const { asked, advisor, state } = setup();
    await advisor.look('peat', SOURCE);
    const f = state().findings!;
    assert.equal(state().status, '');
    assert.equal(f.year, 2025);
    assert.equal(f.papers.direction, 'growing');
    assert.equal(f.papers.change, 1);
    assert.equal(f.preprints?.direction, 'growing');
    assert.deepEqual(f.grants?.slice(-2), [5, 6]);
    assert.deepEqual(
      f.gaining.map((t) => t.name),
      ['Bogs']
    );
    assert.deepEqual(
      f.crowded.map((t) => t.name),
      ['Soils']
    );
    assert.deepEqual(
      f.fields.map((t) => t.name),
      ['Medicine']
    );
    assert.equal(f.venues.length, 1);
    assert.equal(f.venues[0].weeks, 9);
    assert.deepEqual(
      f.servers.map((v) => v.name),
      ['EarthArXiv']
    );
    assert.deepEqual(
      f.funders.map((v) => v.name),
      ['NERC']
    );
    assert.deepEqual(
      f.opportunities.map((o) => o.id),
      ['grants.json:1', 'tenders.json:1']
    );
    assert.deepEqual(
      f.consultations.map((o) => o.id),
      ['consultations.json:1']
    );
    assert.deepEqual(f.signs, ['We built a new sensor.']);
    // Nothing of the document is sent.
    assert.ok(asked.every((u) => !/sensor/.test(u.href)));
  });

  test('does without what is missing, but not without the papers', async () => {
    const down = (broken: RegExp, status = 500) => ({
      fetch: async (url: string) =>
        broken.test(url)
          ? new Response('', { status })
          : Response.json(openAlex(new URL(url))),
    });
    const some = setup(down(/awards|sources|preprint|funders/));
    await some.advisor.look('peat', '');
    const f = some.state().findings!;
    assert.equal(f.grants, null);
    assert.equal(f.preprints, null);
    assert.deepEqual([f.venues, f.funders, f.signs], [[], [], []]);

    const none = setup(down(/./));
    await none.advisor.look('peat', '');
    assert.equal(none.state().status, 'OpenAlex answered 500.');
    const spent = setup(down(/awards/, 429));
    await spent.advisor.look('peat', '');
    assert.match(spent.state().status, /free OpenAlex key/);
    const offline = setup({ fetch: () => Promise.reject(new TypeError('x')) });
    await offline.advisor.look('peat', '');
    assert.equal(offline.state().status, 'OpenAlex couldn’t be reached.');
    assert.equal(offline.state().running, false);
  });

  test('says when there is nothing to look for, or nothing found', async () => {
    const { asked, advisor, state } = setup({
      fetch: async () => Response.json({ group_by: [] }),
      feed: async () => null,
    });
    await advisor.look(' , ', '');
    assert.equal(state().status, 'Write a few keywords first.');
    assert.equal(asked.length, 0);
    await advisor.look('zzz', '');
    assert.match(state().status, /^No papers found/);
    assert.equal(state().findings, null);
  });

  test('a look that is stopped, or whose document closes, says nothing', async () => {
    const { advisor, state } = setup();
    advisor.stop();
    const first = advisor.look('peat', '');
    advisor.stop();
    await first;
    assert.equal(state().status, 'Stopped.');
    const second = advisor.look('peat', '');
    advisor.clear();
    await second;
    assert.deepEqual(state(), { running: false, status: '', findings: null });
  });
});

test('the summary says which way it goes', () => {
  const f = (direction: string) =>
    summaryText({
      year: 2025,
      papers: {
        counts: [0, 0, 0, 0, 0, 0, 0, 1000, 200, 34],
        change: null,
        direction,
      },
    } as unknown as Findings);
  assert.equal(
    f('growing'),
    '1,234 papers from 2023 to 2025. It is growing faster than research as a whole.'
  );
  assert.match(f('steady'), /about as fast/);
  assert.match(f('shrinking'), /more slowly/);
  assert.match(f('unclear'), /too few/);
  assert.equal(yearsText(2025), '2016 to 2025');
});
