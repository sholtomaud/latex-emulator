import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInLine } from './check-in-line.ts';

const state = {
  documentId: 'd',
  on: true,
  asking: false,
  advice: { order: [], why: {}, note: 'The methods hold it up.' },
  askedAt: new Date(2027, 0, 3, 9, 15).getTime(),
  problem: '',
};
const today = new Date(2027, 0, 3, 18);

test('it says when, and what the model made of the document', () => {
  assert.equal(
    checkInLine(state, today),
    'Checked in 09:15: The methods hold it up.'
  );
  assert.equal(
    checkInLine(
      { ...state, advice: { ...state.advice, note: '' } },
      new Date(2027, 0, 5)
    ),
    'Checked in 3 January'
  );
});

test('a request on its way or a problem comes first; never asked, nothing', () => {
  assert.equal(checkInLine({ ...state, asking: true }, today), 'Checking in…');
  assert.equal(
    checkInLine({ ...state, problem: 'HTTP 500.' }, today),
    'Check-in: HTTP 500.'
  );
  assert.equal(checkInLine({ ...state, advice: null }, today), '');
});
