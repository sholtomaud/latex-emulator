import { describe, test } from 'node:test';
import assert from 'node:assert';
import { markAt, reviewMarks } from './margin-view.ts';
import { newThread } from './threads.ts';
import type { Change } from '../changes/changes.ts';

const thread = (id: string, start: number, end: number) =>
  newThread({
    id,
    anchor: { start, end, quote: 'x' },
    author: 'you',
    text: 'Why?',
    at: 1,
  });
const change = (
  id: string,
  start: number,
  end: number,
  old: string
): Change => ({
  id,
  group: id,
  start,
  end,
  old,
  author: 'you',
  at: 1,
});

describe('reviewMarks', () => {
  test('open comments with text left, insertions, and what was deleted', () => {
    const marks = reviewMarks(
      {
        threads: [
          thread('a', 2, 5),
          thread('gone', 0, 0),
          { ...thread('done', 6, 7), status: 'resolved' },
        ],
        focus: 'a',
      },
      {
        changes: [change('i', 10, 12, ''), change('r', 20, 22, 'old\n words')],
        focus: null,
      }
    );
    assert.deepStrictEqual(
      marks.map((m) => [m.kind, m.start, m.end, m.focused, m.title]),
      [
        ['comment', 2, 5, true, undefined],
        ['inserted', 10, 12, false, undefined],
        ['inserted', 20, 22, false, undefined],
        ['deleted', 20, 20, false, 'Deleted: old words'],
      ]
    );
  });

  test('a change in focus comes before a comment; long deletions are cut', () => {
    const [comment, deleted] = reviewMarks(
      { threads: [thread('a', 2, 5)], focus: 'a' },
      { changes: [change('d', 9, 9, 'x'.repeat(500))], focus: 'd' }
    );
    assert.strictEqual(comment.focused, false);
    assert.strictEqual(deleted.focused, true);
    assert.ok(deleted.title!.length < 220 && deleted.title!.endsWith('…'));
  });
});

test('markAt picks the shortest mark at a place', () => {
  const marks = reviewMarks(
    { threads: [thread('a', 0, 50)], focus: null },
    { changes: [change('i', 10, 12, '')], focus: null }
  );
  assert.strictEqual(markAt(marks, 11)?.group, 'i');
  assert.strictEqual(markAt(marks, 30)?.thread, 'a');
  assert.strictEqual(markAt(marks, 60), null);
});
