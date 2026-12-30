import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, parseRecent, splitRecent } from './recent.ts';

const commands = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
  id,
  title: id,
  group: '',
  words: '',
  keys: [],
}));
const ids = (list: { id: string }[]) => list.map((c) => c.id).join('');

describe('the last commands used (#228)', () => {
  test('newest first, each once, and not without end', () => {
    assert.deepEqual(addRecent(['a', 'b'], 'c'), ['c', 'a', 'b']);
    assert.deepEqual(addRecent(['a', 'b', 'c'], 'c'), ['c', 'a', 'b']);
    let many: string[] = [];
    for (let i = 0; i < 50; i++) many = addRecent(many, String(i));
    assert.equal(many.length, 10);
    assert.equal(many[0], '49');
  });

  test('three come out of the list to its top; the rest keep their order', () => {
    const { recent, rest } = splitRecent(commands, ['d', 'a', 'e', 'b']);
    assert.equal(ids(recent), 'dae');
    assert.equal(ids(rest), 'bc');
  });

  test('one that can’t be used now gives its place to the next', () => {
    const { recent, rest } = splitRecent(commands, ['gone', 'd', 'a', 'b']);
    assert.equal(ids(recent), 'dab');
    assert.equal(ids(rest), 'ce');
  });

  test('what was stored is read back; anything else is nothing', () => {
    assert.deepEqual(parseRecent(JSON.stringify(['a', 'b'])), ['a', 'b']);
    assert.deepEqual(parseRecent('["a", 3, null]'), ['a']);
    for (const bad of [null, '', '{', '{}', '3'])
      assert.deepEqual(parseRecent(bad), []);
  });
});
