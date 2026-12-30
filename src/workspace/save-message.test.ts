import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveMessage } from './save-message.ts';

const ok = { name: 'paper', saved: true, status: 'Saved to paper/.' };
const no = { name: 'paper', saved: false, status: 'It changed.' };

test('a save by hand says what really happened, and problems stay longer', () => {
  const say = (saved: boolean, memoryOnly = false) =>
    saveMessage({ saved, memoryOnly, folder: null });
  assert.deepEqual(say(true), { text: 'Saved.', brief: true });
  assert.deepEqual(say(false), { text: 'Not saved.', brief: false });
  assert.deepEqual(say(false, true), { text: 'Not saved.', brief: false });
  assert.match(say(true, true).text, /memory only/);
});

test('with a linked folder it names each place that has the text', () => {
  const say = (saved: boolean, memoryOnly: boolean, folder: typeof ok) =>
    saveMessage({ saved, memoryOnly, folder });
  assert.deepEqual(say(true, false, ok), {
    text: 'Saved, also to paper/.',
    brief: true,
  });
  assert.deepEqual(say(true, true, ok), {
    text: 'Saved to paper/.',
    brief: true,
  });
  assert.deepEqual(say(false, false, ok), {
    text: 'Saved to paper/, but not in this browser.',
    brief: false,
  });
  assert.deepEqual(say(true, false, no), {
    text: 'Saved in this browser, but not to paper/. It changed. See the Storage view.',
    brief: false,
  });
  assert.equal(
    say(true, true, no).text,
    'Not saved to paper/. It changed. See the Storage view.'
  );
  assert.equal(
    say(false, false, no).text,
    'Not saved. It changed. See the Storage view.'
  );
});
