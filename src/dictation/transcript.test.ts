import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heard } from './transcript.ts';

test('final words are joined as they are written', () => {
  assert.deepEqual(
    heard([
      { type: 'commit', words: [{ text: 'A' }, { text: 'model,' }] },
      { type: 'eou' },
      {
        type: 'commit',
        words: [{ text: 'state' }, { text: '-space.', join: true }],
      },
    ]),
    { text: 'A model, state-space.', join: false, partial: '' }
  );
  assert.equal(
    heard([{ type: 'commit', words: [{ text: 's', join: true }] }]).join,
    true
  );
});

test('what isn’t final is told apart, and replaced by the next', () => {
  assert.deepEqual(
    heard([
      { type: 'partial', open: [{ text: 'We' }], tail: [] },
      { type: 'partial', open: [{ text: 'We' }], tail: [{ text: 'show' }] },
    ]),
    { text: '', join: false, partial: 'We show' }
  );
  assert.equal(heard([{ type: 'eou' }]).partial, null);
});

test('the dots of a sentence broken off are left out', () => {
  assert.equal(
    heard([{ type: 'commit', words: [{ text: 'and' }, { text: 'then...' }] }])
      .text,
    'and then'
  );
});
