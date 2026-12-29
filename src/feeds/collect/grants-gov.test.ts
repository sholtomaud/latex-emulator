import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Opportunity } from '../feed.ts';
import type { Collecting } from './collect.ts';
import { MAX_DETAILS, grantsGov, upTo, usDay } from './grants-gov.ts';

const hit = (id: string, more = {}) => ({
  id,
  number: `N-${id}`,
  title: `Soil &amp; water ${id}`,
  agencyCode: 'NSF',
  agency: 'National Science Foundation',
  openDate: '01/05/2027',
  closeDate: '03/31/2027',
  oppStatus: 'posted',
  ...more,
});

/** Answers the two endpoints as grants.gov/api documents them. */
function run(
  hits: unknown[],
  details: (id: number) => unknown,
  previous: Opportunity[] = []
) {
  const asked: { url: string; body: Record<string, unknown> }[] = [];
  const collecting: Collecting = {
    fetch: async (url, init) => {
      const body = JSON.parse(String(init?.body));
      asked.push({ url, body });
      if (url.endsWith('/search2')) {
        const at = body.startRecordNum as number;
        return Response.json({
          data: {
            hitCount: hits.length,
            oppHits: hits.slice(at, at + body.rows),
          },
        });
      }
      return Response.json({ data: details(body.opportunityId) });
    },
    pause: async () => {},
    today: '2027-01-10',
    previous,
    since: '',
  };
  return { asked, collecting };
}

const synopsis = {
  synopsis: {
    synopsisDesc: '<p>Studies of soil.</p><p>And water.</p>',
    awardCeiling: '500000',
    applicantTypes: [{ id: '06', description: 'Universities' }, {}],
  },
};

describe('Grants.gov', () => {
  test('lists opportunities with their descriptions', async () => {
    const { asked, collecting } = run(
      [hit('1'), hit('2', { oppStatus: 'forecasted', closeDate: '' })],
      (id) =>
        id === 1 ? synopsis : { forecast: { forecastDesc: 'Coming soon' } }
    );
    const items = await grantsGov.collect(collecting);
    assert.deepEqual(items[0], {
      id: 'grants.gov:1',
      kind: 'grant',
      title: 'Soil & water 1',
      summary: 'Studies of soil. And water.',
      funder: 'National Science Foundation',
      country: 'US',
      url: 'https://www.grants.gov/search-results-detail/1',
      opens: '2027-01-05',
      closes: '2027-03-31',
      forecast: false,
      amount: 'up to USD 500,000',
      eligibility: ['Universities'],
    });
    assert.equal(items[1].forecast, true);
    assert.equal(items[1].closes, '');
    assert.equal(items[1].summary, 'Coming soon');
    assert.equal(asked[0].body.oppStatuses, 'forecasted|posted');
  });

  test('reads every page, and asks only for descriptions it hasn’t got', async () => {
    const hits = Array.from({ length: 251 }, (_, i) => hit(String(i + 1)));
    const [first] = await grantsGov.collect(
      run([hits[0]], () => synopsis).collecting
    );
    const { asked, collecting } = run(hits, () => synopsis, [
      { ...first, added: '2027-01-01' },
    ]);
    const items = await grantsGov.collect(collecting);
    assert.equal(items.length, 251);
    assert.equal(items[0].summary, first.summary);
    const count = (end: string) =>
      asked.filter((a) => a.url.endsWith(end)).length;
    assert.equal(count('/search2'), 2);
    assert.equal(count('/fetchOpportunity'), 250);
  });

  test('stops asking for descriptions at the night’s limit', async () => {
    const hits = Array.from({ length: MAX_DETAILS + 5 }, (_, i) =>
      hit(String(i + 1))
    );
    const { collecting } = run(hits, () => synopsis);
    const items = await grantsGov.collect(collecting);
    assert.equal(items.filter((o) => o.summary).length, MAX_DETAILS);
    assert.equal(items.length, MAX_DETAILS + 5);
  });

  test('keeps an opportunity whose description fails, and skips broken ones', async () => {
    const { collecting } = run([hit('1'), hit('x'), null], () => {
      throw new Error('down');
    });
    const items = await grantsGov.collect(collecting);
    assert.equal(items.length, 1);
    assert.equal(items[0].summary, '');
  });
});

test('usDay and upTo give nothing for what isn’t there', () => {
  assert.equal(usDay('2027-01-05'), '');
  assert.equal(usDay(null), '');
  assert.equal(upTo('none'), '');
  assert.equal(upTo('0'), '');
});
