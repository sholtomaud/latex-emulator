import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveMessage } from './save-message.ts';

test('a save by hand says what really happened', () => {
  assert.equal(saveMessage({ saved: true, memoryOnly: false }), 'Saved.');
  assert.equal(saveMessage({ saved: false, memoryOnly: false }), 'Not saved.');
  assert.equal(saveMessage({ saved: false, memoryOnly: true }), 'Not saved.');
  assert.match(saveMessage({ saved: true, memoryOnly: true }), /memory only/);
});
