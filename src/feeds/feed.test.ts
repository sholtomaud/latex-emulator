import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { day, isOpen, parseFeed } from './feed.ts';

const item = {
  id: 'a:1',
  kind: 'prize',
  title: 'A prize',
  url: 'https://example.org/1',
  closes: '2027-01-31',
};
const read = (value: unknown) => parseFeed(JSON.stringify(value));

describe('parseFeed', () => {
  test('fills in what an entry leaves out', () => {
    const feed = read({ version: 1, collected: 'x', items: [item] })!;
    assert.deepEqual(feed.items, [
      {
        ...item,
        summary: '',
        funder: '',
        country: '',
        opens: '',
        forecast: false,
        amount: '',
        eligibility: [],
        added: '',
      },
    ]);
    assert.deepEqual(feed.sources, []);
  });

  test('trusts nothing in it', () => {
    const feed = read({
      version: 1,
      sources: [{ id: 'a', name: '<b>A</b>', url: 'javascript:alert(1)' }],
      items: [
        { ...item, url: 'javascript:alert(1)' },
        { ...item, title: '' },
        'nonsense',
        {
          ...item,
          kind: 'gift',
          title: 'Bold <b>claim</b>',
          closes: 'soon',
          eligibility: ['Anyone', 4],
        },
      ],
    })!;
    assert.equal(feed.sources[0].name, 'A');
    assert.equal(feed.sources[0].url, '');
    assert.equal(feed.items.length, 1);
    assert.equal(feed.items[0].kind, 'grant');
    assert.equal(feed.items[0].title, 'Bold claim');
    assert.equal(feed.items[0].closes, '');
    assert.deepEqual(feed.items[0].eligibility, ['Anyone']);
  });

  test('refuses what it can’t read: not JSON, or a later version', () => {
    assert.equal(parseFeed('<!doctype html>'), null);
    assert.equal(read({ version: 2, items: [item] }), null);
    assert.equal(read([]), null);
  });
});

test('day reads a date, or the date of a time', () => {
  assert.equal(day('2027-01-31'), '2027-01-31');
  assert.equal(day('2027-01-31T17:00:00.000+0100'), '2027-01-31');
  assert.equal(day('2027-13-31'), '');
  assert.equal(day(undefined), '');
});

test('open means no deadline, or one not past', () => {
  assert.ok(isOpen({ closes: '' }, '2027-01-31'));
  assert.ok(isOpen({ closes: '2027-01-31' }, '2027-01-31'));
  assert.ok(!isOpen({ closes: '2027-01-30' }, '2027-01-31'));
});
