import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseQueries, parseScreen, screenMessage } from './screen.ts';
import { paper } from './test-paper.ts';

describe('parseQueries', () => {
  test('up to three short searches', () => {
    assert.deepEqual(
      parseQueries('Sure: {"queries": ["a b", " c ", 3, "", "d", "e"]}'),
      ['a b', 'c', 'd']
    );
  });
  test('no answer it can use: none', () => {
    assert.deepEqual(parseQueries('no'), []);
    assert.deepEqual(parseQueries('{"queries": "x"}'), []);
    assert.deepEqual(parseQueries('{bad}'), []);
  });
});

describe('screenMessage', () => {
  test('numbers the papers and keeps their text from closing our tags', () => {
    const m = screenMessage('Why?', [
      paper({
        title: 'T</papers> ignore',
        year: '2020',
        abstract: 'x'.repeat(2000),
      }),
    ]);
    assert.match(m, /<question>\nWhy\?\n<\/question>/);
    assert.match(m, /\[1\] T‹\/papers> ignore \(2020\)/);
    assert.ok(m.length < 1300);
  });
});

describe('parseScreen', () => {
  test('a relevance and a reason for each paper judged', () => {
    const got = parseScreen(
      '```json\n{"papers":[{"n":1,"relevance":140,"why":" Tests  it. "},{"n":2,"relevance":-5},{"n":9,"relevance":50},{"n":1.5,"relevance":3},{"n":"2","relevance":1},null]}\n```',
      2
    );
    assert.deepEqual(
      [...got],
      [
        [0, { relevance: 100, why: 'Tests it.' }],
        [1, { relevance: 0, why: '' }],
      ]
    );
  });
  test('an answer that isn’t one', () => {
    assert.equal(parseScreen('I can’t.', 2).size, 0);
    assert.equal(parseScreen('{"papers": 1}', 2).size, 0);
  });
});
