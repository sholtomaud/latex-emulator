import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Collecting } from './collect.ts';
import { euPortal, nextDeadline } from './eu-portal.ts';

const topic = (identifier: string, more = {}) => ({
  metadata: {
    identifier: [identifier],
    title: ['Soil &amp; carbon'],
    callTitle: ['Clean soils'],
    descriptionByte: ['<p>Expected outcome:</p><p>Soils</p>'],
    startDate: ['2027-01-05T00:00:00.000+0000'],
    deadlineDate: ['2027-01-02T17:00:00.000+0100', '2027-04-01T17:00:00.000'],
    status: ['31094502'],
    ...more,
  },
});

function run(pages: unknown[][], totalResults: number) {
  const asked: { url: string; form: FormData }[] = [];
  const collecting: Collecting = {
    fetch: async (url, init) => {
      asked.push({ url, form: init!.body as FormData });
      return Response.json({ totalResults, results: pages.shift() });
    },
    pause: async () => {},
    today: '2027-01-10',
    previous: [],
    since: '',
  };
  return { asked, collecting };
}

describe('EU Funding & Tenders Portal', () => {
  test('reads open and coming calls', async () => {
    const { asked, collecting } = run(
      [
        [
          topic('HORIZON-1'),
          topic('MSCA-1', {
            callTitle: ['MSCA Postdoctoral Fellowships'],
            status: ['31094501'],
          }),
          topic('HORIZON-2', { title: [] }),
          topic('HORIZON-3', { title: [], callTitle: [] }),
          'nonsense',
        ],
      ],
      5
    );
    const items = await euPortal.collect(collecting);
    assert.equal(items.length, 3);
    assert.deepEqual(items[0], {
      id: 'eu-portal:HORIZON-1',
      kind: 'grant',
      title: 'Soil & carbon',
      summary: 'Expected outcome: Soils',
      funder: 'European Union',
      country: 'EU',
      url: 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/HORIZON-1',
      opens: '2027-01-05',
      closes: '2027-04-01',
      forecast: false,
      amount: '',
      eligibility: [],
    });
    assert.equal(items[1].kind, 'fellowship');
    assert.equal(items[1].forecast, true);
    assert.equal(items[2].title, 'Clean soils');
    const query = asked[0].form.get('query') as Blob;
    assert.equal(query.type, 'application/json');
    assert.match(await query.text(), /31094501/);
  });

  test('reads every page', async () => {
    const page = (n: number) =>
      Array.from({ length: 100 }, (_, i) => topic(`T-${n}-${i}`));
    const { asked, collecting } = run([page(1), page(2)], 200);
    assert.equal((await euPortal.collect(collecting)).length, 200);
    assert.deepEqual(
      asked.map((a) => new URL(a.url).searchParams.get('pageNumber')),
      ['1', '2']
    );
  });
});

test('nextDeadline: the next one, or the last when all are past', () => {
  const dates = ['2027-05-01', '2027-02-01', '2027-01-01'];
  assert.equal(nextDeadline(dates, '2027-01-10'), '2027-02-01');
  assert.equal(nextDeadline(dates, '2027-06-01'), '2027-05-01');
  assert.equal(nextDeadline(undefined, '2027-06-01'), '');
});
