import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { JournalFeed } from '../journals.ts';
import {
  collectJournals,
  journalsFrom,
  parseCsv,
  readJournalFeed,
} from './doaj.ts';

const HEAD =
  '\uFEFFJournal title,Journal ISSN (print version),Journal EISSN (online version),Average number of weeks between article submission and publication,APC,APC amount';
const CSV = `${HEAD}
"Soils, and ""Peat""",1234-5678,2345-678x,12,Yes,1500  USD
Free,,1111-1111,8,No,
None,,,8,No,
`;
const now = new Date('2027-01-10T03:00:00Z');
const old = (collected: string): JournalFeed => ({
  version: 1,
  collected,
  licence: '',
  journals: [['1234-5678', 1, '']],
});

test('parseCsv reads quotes, commas, empty fields and line ends', () => {
  assert.deepEqual(parseCsv('a,"b ""c"", d"\r\n,"x\ny"\n1,'), [
    ['a', 'b "c", d'],
    ['', 'x\ny'],
    ['1', ''],
  ]);
  assert.deepEqual(parseCsv(''), []);
});

test('journalsFrom keeps ISSNs, weeks and fees', () => {
  assert.deepEqual(journalsFrom(CSV), [
    ['1234-5678 2345-678X', 12, '1500 USD'],
    ['1111-1111', 8, 'no fee'],
  ]);
  assert.throws(() => journalsFrom('a,b\n1,2'), /no column like/);
});

test('readJournalFeed takes a feed with journals in it, or nothing', () => {
  const feed = old('2027-01-01T03:00:00Z');
  assert.deepEqual(readJournalFeed(JSON.stringify(feed)), feed);
  for (const text of [null, '<html>', '{"version":1}'])
    assert.equal(readJournalFeed(text), null);
});

describe('collectJournals', () => {
  const answer = (text: string, status = 200) => ({
    now,
    fetch: async () => new Response(text, { status }),
  });

  test('reads the list, once a week', async () => {
    const first = await collectJournals(null, answer(CSV));
    assert.equal(first.problem, '');
    assert.equal(first.feed.journals.length, 2);
    assert.equal(first.feed.collected, now.toISOString());
    const fresh = old('2027-01-05T03:00:00Z');
    const again = await collectJournals(fresh, {
      now,
      fetch: () => assert.fail('asked'),
    });
    assert.equal(again.feed, fresh);
  });

  test('keeps the published list when DOAJ fails', async () => {
    const before = old('2027-01-01T03:00:00Z');
    for (const [options, problem] of [
      [answer('', 503), 'answered 503'],
      [answer(`${HEAD}\n`), 'gave no journals'],
      [{ now, fetch: () => Promise.reject('gone') }, 'gone'],
    ] as [ReturnType<typeof answer>, string][]) {
      const got = await collectJournals(before, options);
      assert.equal(got.feed, before);
      assert.equal(got.problem, problem);
    }
    const none = await collectJournals(null, answer('', 503));
    assert.deepEqual(none.feed.journals, []);
  });
});
