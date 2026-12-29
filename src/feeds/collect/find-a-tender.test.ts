import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Opportunity } from '../feed.ts';
import type { Collecting } from './collect.ts';
import { findATender } from './find-a-tender.ts';

const release = (n: number, tender = {}, more = {}) => ({
  ocid: `ocds-h6vhtk-${n}`,
  id: `00000${n}-2027`,
  date: '2027-01-08T10:00:00Z',
  buyer: { name: 'Defra' },
  tender: {
    title: 'Peat survey',
    description: 'A survey of peat.',
    status: 'active',
    classification: { scheme: 'CPV', id: '73110000' },
    value: { amount: 120000, currency: 'GBP' },
    tenderPeriod: { endDate: '2027-02-01T12:00:00Z' },
    ...tender,
  },
  ...more,
});

function run(answers: unknown[], since = '', previous: Opportunity[] = []) {
  const asked: URL[] = [];
  const collecting: Collecting = {
    fetch: async (url) => {
      asked.push(new URL(url));
      return Response.json(answers.shift());
    },
    pause: async () => {},
    today: '2027-01-10',
    previous,
    since,
  };
  return { asked, collecting };
}

describe('Find a Tender', () => {
  test('keeps open research tenders only', async () => {
    const { asked, collecting } = run([
      {
        releases: [
          release(1),
          release(2, { classification: { id: '45000000' } }),
          release(3, {
            classification: undefined,
            items: [{ additionalClassifications: [{ id: 73200000 }] }],
            value: undefined,
            status: undefined,
          }),
          release(4, { status: 'cancelled' }),
          release(5, { tenderPeriod: undefined }),
          null,
        ],
      },
    ]);
    const items = await findATender.collect(collecting);
    assert.deepEqual(
      items.map((o) => o.id),
      ['find-a-tender:ocds-h6vhtk-1', 'find-a-tender:ocds-h6vhtk-3']
    );
    assert.deepEqual(items[0], {
      id: 'find-a-tender:ocds-h6vhtk-1',
      kind: 'tender',
      title: 'Peat survey',
      summary: 'A survey of peat.',
      funder: 'Defra',
      country: 'GB',
      url: 'https://www.find-tender.service.gov.uk/Notice/000001-2027',
      opens: '2027-01-08',
      closes: '2027-02-01',
      forecast: false,
      amount: 'GBP 120,000',
      eligibility: [],
    });
    assert.equal(items[1].amount, '');
    // A month back, the first time.
    assert.equal(
      asked[0].searchParams.get('updatedFrom'),
      '2026-12-11T00:00:00'
    );
  });

  test('later nights read what changed, and drop what was withdrawn', async () => {
    const before = await findATender.collect(
      run([{ releases: [release(1), release(2), release(3)] }]).collecting
    );
    const { asked, collecting } = run(
      [
        {
          releases: [
            release(1, { status: 'withdrawn' }),
            release(2, { title: 'Peat survey, extended' }),
            // An older release of the same tender, read after it.
            release(2, {}, { date: '2027-01-07T10:00:00Z' }),
          ],
          links: {
            next: 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages?cursor=b',
          },
        },
        {
          releases: [release(4)],
          links: { next: 'https://elsewhere.example/' },
        },
      ],
      '2027-01-09T03:41:00.000Z',
      before.map((o) => ({ ...o, added: '2027-01-02' }))
    );
    const items = await findATender.collect(collecting);
    assert.deepEqual(
      items.map((o) => o.title),
      ['Peat survey, extended', 'Peat survey', 'Peat survey']
    );
    assert.equal(asked.length, 2);
    assert.equal(
      asked[0].searchParams.get('updatedFrom'),
      '2027-01-09T03:41:00'
    );
    assert.equal(asked[1].searchParams.get('cursor'), 'b');
  });
});
