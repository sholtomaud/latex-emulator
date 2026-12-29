import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJournals } from './journals.ts';

test('a journal is found by either ISSN', () => {
  const facts = parseJournals(
    JSON.stringify({
      version: 1,
      journals: [
        ['1234-5678 2345-678X', 12, '1500 USD'],
        ['1111-1111', 0, ''],
        ['nonsense', 3, ''],
        'nonsense',
      ],
    })
  );
  assert.deepEqual(facts.get('2345-678X'), { weeks: 12, fee: '1500 USD' });
  assert.deepEqual(facts.get('1234-5678'), facts.get('2345-678X'));
  assert.deepEqual(facts.get('1111-1111'), { weeks: null, fee: '' });
  assert.equal(facts.size, 3);
});

test('anything else gives no journals', () => {
  assert.equal(parseJournals('<html>').size, 0);
  assert.equal(parseJournals('{"version":2,"journals":[]}').size, 0);
});
