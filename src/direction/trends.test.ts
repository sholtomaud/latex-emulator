import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  byYear,
  change,
  changeText,
  directionOf,
  evidenceUrl,
  moving,
  questions,
  readGroups,
  readVenues,
  searchOf,
  spans,
  venueQuestion,
} from './trends.ts';

test('searchOf quotes each keyword and drops query syntax', () => {
  assert.equal(
    searchOf(['soil carbon', 'peat* (bog)']),
    '"soil carbon" OR "peat bog"'
  );
  assert.equal(
    searchOf(['a', 'b', 'c', 'd', 'e', 'f']).split(' OR ').length,
    5
  );
  assert.equal(searchOf(['"']), '');
});

test('the questions carry the keywords, the years and the key, and no more', () => {
  const q = questions(['peat'], 2025, { openAlexKey: 'k' });
  const years = new URL(q.years.url);
  assert.deepEqual(Object.fromEntries(years.searchParams), {
    'search.title_and_abstract': '"peat"',
    filter: 'publication_year:>2015,publication_year:<2026',
    group_by: 'publication_year',
    per_page: '200',
    api_key: 'k',
  });
  assert.equal(
    new URL(q.allYears.url).searchParams.has('search.title_and_abstract'),
    false
  );
  assert.match(
    new URL(q.topicsBefore.url).searchParams.get('filter')!,
    />2019.*<2023/
  );
  assert.match(
    new URL(q.grants.url).searchParams.get('filter')!,
    /^start_year:>2015/
  );
});

describe('counts', () => {
  test('readGroups gives short ids, largest first, without the unknown', () => {
    assert.deepEqual(
      readGroups({
        group_by: [
          {
            key: 'https://openalex.org/T1',
            key_display_name: 'Peat',
            count: 2,
          },
          {
            key: 'https://openalex.org/T2',
            key_display_name: 'Soil',
            count: 5,
          },
          { key: 'unknown', key_display_name: 'unknown', count: 9 },
          { key: null, count: 3 },
          { key: 'T3' },
        ],
      }),
      [
        { key: 'T2', name: 'Soil', count: 5 },
        { key: 'T1', name: 'Peat', count: 2 },
      ]
    );
    assert.deepEqual(readGroups('nonsense'), []);
  });

  test('byYear fills the years without papers; spans adds up the last two', () => {
    const counts = byYear(
      [
        { key: '2025', name: '', count: 4 },
        { key: '2022', name: '', count: 3 },
        { key: '2016', name: '', count: 1 },
      ],
      2025
    );
    assert.deepEqual(counts, [1, 0, 0, 0, 0, 0, 3, 0, 0, 4]);
    assert.deepEqual(spans(counts), [4, 3]);
  });

  test('change is measured against the growth of all research', () => {
    assert.equal(change(150, 100, 1.5), 0);
    assert.equal(directionOf(change(300, 100, 1.5)), 'growing');
    assert.equal(directionOf(change(100, 100, 1.5)), 'shrinking');
    assert.equal(directionOf(change(160, 100, 1.5)), 'steady');
    assert.equal(directionOf(change(5, 4, 1)), 'unclear');
    assert.equal(change(50, 40, 0), null);
    assert.equal(change(50, 0, 1), Infinity);
  });

  test('changeText', () => {
    assert.deepEqual([0.4, -0.12, Infinity, null].map(changeText), [
      '+40%',
      '−12%',
      'new',
      '',
    ]);
  });

  test('moving pairs each group with what it was', () => {
    const g = (key: string, count: number) => ({ key, name: key, count });
    assert.deepEqual(
      moving([g('a', 30), g('b', 20)], [g('a', 20)], 1).map((m) => m.change),
      [0.5, Infinity]
    );
  });
});

describe('venues', () => {
  const groups = [
    { key: 'S1', name: 'A', count: 3 },
    { key: 'S2', name: 'B', count: 9 },
  ];

  test('are asked for by id', () => {
    const url = new URL(venueQuestion(groups, {}).url);
    assert.equal(url.pathname, '/sources');
    assert.equal(url.searchParams.get('filter'), 'ids.openalex:S1|S2');
  });

  test('are read field by field, most papers first', () => {
    const venues = readVenues(
      {
        results: [
          {
            id: 'https://openalex.org/S1',
            display_name: 'A',
            homepage_url: 'javascript:1',
          },
          {
            id: 'https://openalex.org/S2',
            display_name: 'B',
            type: 'journal',
            homepage_url: 'https://b.example/',
            issn: ['1234-5678'],
            is_oa: true,
            apc_usd: 1500,
            summary_stats: { '2yr_mean_citedness': 2.5 },
            host_organization_name: 'P',
          },
          { id: 'https://openalex.org/S3', display_name: 'C' },
        ],
      },
      groups
    );
    assert.deepEqual(venues, [
      {
        id: 'S2',
        name: 'B',
        papers: 9,
        type: 'journal',
        url: 'https://b.example/',
        issns: ['1234-5678'],
        openAccess: true,
        apc: 1500,
        citedness: 2.5,
        publisher: 'P',
      },
      {
        id: 'S1',
        name: 'A',
        papers: 3,
        type: '',
        url: '',
        issns: [],
        openAccess: false,
        apc: null,
        citedness: null,
        publisher: '',
      },
    ]);
  });
});

test('evidenceUrl opens the same papers on OpenAlex', () => {
  const url = new URL(evidenceUrl(['peat'], 2025, 'primary_topic.id:T1'));
  assert.equal(
    url.searchParams.get('filter'),
    'title_and_abstract.search:"peat",publication_year:2023-2025,primary_topic.id:T1'
  );
});
