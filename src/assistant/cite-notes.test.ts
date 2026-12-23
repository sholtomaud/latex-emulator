import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citeNote } from './cite-notes.ts';
import type { CiteCheck, CiteState } from '../references/cite-check.ts';

const note = (state: CiteState, over: Partial<CiteCheck> = {}) =>
  citeNote({ key: 'a_b_1999', state, candidates: [], ...over });

test('each answer about a citation reads as what to do next', () => {
  assert.equal(note('library'), '');
  assert.match(note('checking'), /^Looking for a_b_1999 in Zotero/);
  assert.match(note('zotero'), /is in Zotero\. Using this adds it/);
  assert.match(note('missing'), /may not exist\.$/);
  assert.match(note('no-zotero'), /Connect Zotero/);
  assert.match(note('failed', { message: 'Closed.' }), /searched: Closed\.$/);
  assert.equal(note('unchecked'), 'a_b_1999 isn’t in your references.');
  assert.match(
    note('missing', {
      candidates: [
        { key: 'k', authors: 'A', year: '1999', title: 'T', from: 'library' },
      ],
    }),
    /The closest you have:$/
  );
});
