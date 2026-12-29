import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ChangesController,
  MemoryChanges,
} from '../changes/changes-controller.ts';
import { replaceText } from '../changes/changes.ts';
import {
  sameSuggestions,
  suggestionMarks,
  suggestionsIn,
} from './suggestions.ts';

/** A controller with an editor in memory. */
function editing(text: string) {
  let version = 1;
  let n = 0;
  const c = new ChangesController({
    store: new MemoryChanges(),
    newId: () => `s${++n}`,
    now: () => 1,
    edit(edits) {
      text = replaceText(text, edits);
      c.applyEdits(edits, text, { version: ++version, undoing: false });
      return true;
    },
  });
  c.sourceReplaced(text, version);
  return c;
}

test('one suggestion is one item, with the text before and after it', () => {
  const c = editing('A.\nThe quick brown fox runs.\n');
  c.suggest({
    start: 3,
    end: 28,
    text: 'The slow brown fox sleeps.',
    author: 'assistant',
    note: 'Calmer',
  });
  const [s, ...more] = suggestionsIn(c.store.getState());
  assert.deepEqual(more, []);
  assert.equal(s.intent, 'Calmer');
  assert.equal(s.line, 2);
  assert.equal(s.old, 'quick brown fox runs');
  assert.equal(s.text, 'slow brown fox sleeps');
  assert.equal(
    c.store.getState().source.slice(s.start, s.end),
    'slow brown fox sleeps'
  );
  assert.deepEqual(
    suggestionMarks(c.store.getState()).map((m) => [m.old, m.author, m.hover]),
    [
      ['quick', 'assistant', 'Suggested change.\nCalmer\nIt was: quick'],
      ['runs', 'assistant', 'Suggested change.\nCalmer\nIt was: runs'],
    ]
  );
});

test('a host hears about a suggestion that changed, not one that moved', () => {
  const c = editing('One two.');
  c.suggest({ start: 4, end: 7, text: 'three', author: 'assistant' });
  const before = suggestionsIn(c.store.getState());
  assert.equal(before[0].intent, '');
  c.applyEdits([{ start: 0, end: 0, text: 'x' }], 'xOne three.', {
    version: 9,
    undoing: false,
  });
  const moved = suggestionsIn(c.store.getState());
  assert.equal(moved[0].start, before[0].start + 1);
  assert.ok(sameSuggestions(before, moved));
  assert.ok(!sameSuggestions(before, []));
  c.applyEdits([{ start: 6, end: 6, text: '!' }], 'xOne t!hree.', {
    version: 10,
    undoing: false,
  });
  assert.ok(!sameSuggestions(moved, suggestionsIn(c.store.getState())));
});
