import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../latex/parser/parser.ts';
import { goalEdit, wordGoal } from './goal.ts';

const goal = (source: string) => wordGoal(source, parse(source).root);
const set = (source: string, words: number | null) => {
  const edit = goalEdit(source, words);
  return edit
    ? source.slice(0, edit.start) + edit.text + source.slice(edit.end)
    : source;
};
const DOC =
  '\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n';

describe('the word goal (#240)', () => {
  test('is a comment under \\begin{document}, or at the start of a fragment', () => {
    assert.equal(goal(DOC), null);
    assert.deepEqual(
      goal(DOC.replace('\nText', '\n% Goal: 3,000 words\nText')),
      {
        words: 3000,
        kind: 'goal',
      }
    );
    assert.deepEqual(goal('% goal: 1 word\nText'), { words: 1, kind: 'goal' });
    // A section's, or not in words, or nothing.
    assert.equal(goal('\\section{A}\n% goal: 5 words\nText'), null);
    assert.equal(goal('% goal: 5 pages\nText'), null);
    assert.equal(goal('% goal: 0 words\nText'), null);
  });

  test('a stated limit in words stands in for a goal, which wins', () => {
    assert.deepEqual(goal('% limit: 750 words\nText'), {
      words: 750,
      kind: 'limit',
    });
    assert.deepEqual(goal('% limit: 750 words\n% goal: 700 words\nText'), {
      words: 700,
      kind: 'goal',
    });
  });

  test('setting one adds the comment, and changing it changes the number', () => {
    const first = set(DOC, 3000);
    assert.equal(
      first,
      DOC.replace('{document}\nText', '{document}\n% goal: 3,000 words\nText')
    );
    assert.equal(set(first, 500), first.replace('3,000', '500'));
    assert.equal(goalEdit(first, 3000), null);
    assert.equal(set('Text', 20), '% goal: 20 words\nText');
    assert.equal(set('', 20), '% goal: 20 words\n');
  });

  test('text or a comment on the same line is kept', () => {
    for (const rest of ['Text.', ' % A note.\nText.']) {
      const source = `\\begin{document}${rest}\n\\end{document}`;
      const changed = set(source, 9);
      assert.deepEqual(goal(changed), { words: 9, kind: 'goal' });
      assert.ok(changed.includes(`\n${rest}`), changed);
    }
  });

  test('removing it takes the whole comment, and nothing else', () => {
    assert.equal(set(set(DOC, 3000), null), DOC);
    assert.equal(set(set('Text', 20), null), 'Text');
    assert.equal(set(DOC, null), DOC);
    const crlf = DOC.replaceAll('\n', '\r\n');
    assert.deepEqual(goal(set(crlf, 9)), { words: 9, kind: 'goal' });
    assert.equal(
      set(crlf.replace('\r\nText', '\r\n% goal: 9 words\r\nText'), null),
      crlf
    );
    assert.equal(
      set('\\begin{document} % goal: 9 words\nA\\end{document}', null),
      '\\begin{document}\nA\\end{document}'
    );
    // The limit is the author's own: it stays.
    const limited = '% limit: 750 words\nText';
    assert.equal(set(set(limited, 700), null), limited);
  });
});
