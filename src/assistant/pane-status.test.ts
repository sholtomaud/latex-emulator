import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Dismissals,
  privacyNote,
  privacySummary,
  pointsToSetup,
} from './pane-status.ts';

const s = {
  provider: 'Gemini (Google)',
  mayRead: false,
  suggesting: false,
  checkingIn: false,
  suggestModel: '',
  ready: true,
};

describe('what the assistant pane says is sent', () => {
  test('one line: who answers, and whether the document goes there', () => {
    assert.equal(
      privacySummary(s),
      'Gemini (Google) gets your messages, not the document'
    );
    assert.equal(
      privacySummary({ ...s, mayRead: true }),
      'Gemini (Google) gets this document'
    );
    assert.equal(
      privacySummary({ ...s, mayRead: true, suggesting: true }),
      'Gemini (Google) gets this document, also as you type'
    );
    assert.equal(
      privacySummary({ ...s, ready: false }),
      'Gemini (Google) isn’t set up yet'
    );
  });

  test('the full wording, for the settings', () => {
    assert.equal(
      privacyNote(s),
      'Only your messages are sent, not the document.'
    );
    assert.equal(
      privacyNote({ ...s, mayRead: true }),
      'Each message sends this document’s source to Gemini (Google).'
    );
    assert.equal(
      privacyNote({
        ...s,
        mayRead: true,
        suggesting: true,
        suggestModel: 'flash-lite',
      }),
      'Each message sends this document’s source to Gemini (Google). As you type, the text around the cursor goes there too (flash-lite).'
    );
    assert.equal(
      privacyNote({ ...s, mayRead: true, checkingIn: true }),
      'Each message sends this document’s source to Gemini (Google). Now and then, headings, counts and what is waiting (comments too) go there to choose what to do next.'
    );
    assert.match(
      privacyNote({ ...s, mayRead: true, suggesting: true }),
      /goes there too\.$/
    );
  });
});

describe('problems in the pane', () => {
  test('a dismissed problem stays away until it changes or comes back', () => {
    const d = new Dismissals();
    assert.equal(d.show('Review paused: HTTP 500'), 'Review paused: HTTP 500');
    d.dismiss('Review paused: HTTP 500');
    assert.equal(d.show('Review paused: HTTP 500'), '');
    assert.equal(d.show('Review paused: HTTP 429'), 'Review paused: HTTP 429');
    // Fixed, then broken again the same way: say so again.
    d.dismiss('Review paused: HTTP 429');
    assert.equal(d.show(''), '');
    assert.equal(d.show('Review paused: HTTP 429'), 'Review paused: HTTP 429');
  });

  test('only a problem that setup can fix points there', () => {
    assert.equal(pointsToSetup('Add one in Assistant setup.'), true);
    assert.equal(pointsToSetup('HTTP 500'), false);
  });
});
