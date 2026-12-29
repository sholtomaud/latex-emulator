import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Collecting } from './collect.ts';
import { inEnglish, ted } from './ted.ts';

const notice = (number: string, more = {}) => ({
  'publication-number': number,
  'notice-title': { deu: 'Bodenforschung', eng: 'Germany – Soil research' },
  'description-proc': { deu: ['Böden'] },
  'buyer-name': { deu: ['Universität Bonn'] },
  'publication-date': '2027-01-05+01:00',
  'deadline-receipt-tender-date-lot': ['2027-02-10+01:00', '2027-02-01+01:00'],
  ...more,
});

function run(answers: unknown[]) {
  const asked: Record<string, unknown>[] = [];
  const collecting: Collecting = {
    fetch: async (_url, init) => {
      asked.push(JSON.parse(String(init?.body)));
      return Response.json(answers.shift());
    },
    pause: async () => {},
    today: '2027-01-10',
    previous: [],
    since: '',
  };
  return { asked, collecting };
}

describe('TED', () => {
  test('reads research tenders, in English where there is some', async () => {
    const { asked, collecting } = run([
      {
        notices: [
          notice('12-2027'),
          notice('bad'),
          notice('13-2027', { 'notice-title': {} }),
        ],
        iterationNextToken: 'more',
      },
    ]);
    const items = await ted.collect(collecting);
    assert.deepEqual(items, [
      {
        id: 'ted:12-2027',
        kind: 'tender',
        title: 'Germany – Soil research',
        summary: 'Böden',
        funder: 'Universität Bonn',
        country: 'EU',
        url: 'https://ted.europa.eu/en/notice/-/detail/12-2027',
        opens: '2027-01-05',
        closes: '2027-02-01',
        forecast: false,
        amount: '',
        eligibility: [],
      },
    ]);
    assert.match(String(asked[0].query), /73000000/);
  });

  test('follows the token while pages are full', async () => {
    const full = Array.from({ length: 250 }, (_, i) => notice(`${i}-2027`));
    const { asked, collecting } = run([
      { notices: full, iterationNextToken: 'next' },
      { notices: [notice('999-2027')] },
    ]);
    assert.equal((await ted.collect(collecting)).length, 251);
    assert.equal(asked[0].iterationNextToken, undefined);
    assert.equal(asked[1].iterationNextToken, 'next');
  });
});

test('inEnglish reads a text, a list or a text by language', () => {
  assert.equal(inEnglish('A'), 'A');
  assert.equal(inEnglish(['A', 'B']), 'A');
  assert.equal(inEnglish({ fra: 'Un', eng: ['One'] }), 'One');
  assert.equal(inEnglish({}), '');
  assert.equal(inEnglish(undefined), '');
});
