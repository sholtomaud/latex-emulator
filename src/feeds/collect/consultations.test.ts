import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Collecting } from './collect.ts';
import { federalRegister, govUk } from './consultations.ts';

function run(answer: unknown) {
  const asked: URL[] = [];
  const collecting: Collecting = {
    fetch: async (url) => {
      asked.push(new URL(url));
      return Response.json(answer);
    },
    pause: async () => {},
    today: '2027-01-10',
    previous: [],
    since: '',
  };
  return { asked, collecting };
}

test('the Federal Register’s proposed rules still open for comment', async () => {
  const { asked, collecting } = run({
    results: [
      {
        document_number: '2027-00001',
        title: 'Peat rule',
        abstract: 'On peat.',
        agencies: [{ name: 'EPA' }, {}],
        publication_date: '2027-01-05',
        comments_close_on: '2027-03-01',
        html_url: 'https://www.federalregister.gov/documents/1',
      },
      { document_number: '2', html_url: 'https://elsewhere.example/' },
      null,
    ],
  });
  assert.deepEqual(await federalRegister.collect(collecting), [
    {
      id: 'federal-register:2027-00001',
      kind: 'consultation',
      title: 'Peat rule',
      summary: 'On peat.',
      funder: 'EPA',
      country: 'US',
      url: 'https://www.federalregister.gov/documents/1',
      opens: '2027-01-05',
      closes: '2027-03-01',
      forecast: false,
      amount: '',
      eligibility: [],
    },
  ]);
  assert.equal(
    asked[0].searchParams.get('conditions[comment_date][gte]'),
    '2027-01-10'
  );
});

test('GOV.UK’s open consultations', async () => {
  const { collecting } = run({
    results: [
      {
        title: 'Peat in compost',
        description: 'We want views.',
        link: '/government/consultations/peat',
        public_timestamp: '2027-01-05T09:00:00Z',
        organisations: [{ title: 'Defra' }],
        end_date: '2027-02-28T23:45:00Z',
      },
      { title: 'Odd', link: '//elsewhere.example' },
      { title: 'Odd', link: 'javascript:alert(1)' },
    ],
  });
  const items = await govUk.collect(collecting);
  assert.equal(items.length, 1);
  assert.equal(
    items[0].url,
    'https://www.gov.uk/government/consultations/peat'
  );
  assert.equal(items[0].closes, '2027-02-28');
  assert.equal(items[0].funder, 'Defra');
});
