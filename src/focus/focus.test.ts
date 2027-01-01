import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  focusItems,
  needsAnswer,
  questionIn,
  step,
  topItems,
} from './focus.ts';
import type { FocusInput } from './focus.ts';
import { newThread } from '../comments/threads.ts';
import type { Author, Thread } from '../comments/threads.ts';
import type { Change } from '../changes/changes.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

const thread = (
  id: string,
  start: number,
  text: string,
  more: Partial<Thread> & { author?: Author; name?: string } = {}
): Thread => {
  const { author = 'assistant', name, ...rest } = more;
  const anchor = { start, end: start + 5, quote: 'quote' };
  return { ...newThread({ id, anchor, author, name, text, at: 1 }), ...rest };
};
const change = (group: string, start: number): Change => ({
  id: `${group}${start}`,
  group,
  start,
  end: start + 2,
  old: 'x',
  author: 'assistant',
  at: 1,
});
const error = (start: number, message: string): Diagnostic => ({
  range: { start, end: start + 1 },
  severity: 'error',
  code: 'syntax/x',
  message,
  source: 'syntax',
});
const list = (input: Partial<FocusInput>) =>
  focusItems({
    threads: [],
    changes: [],
    diagnostics: [],
    sections: [
      { title: 'Front matter', range: { start: 0, end: 50 } },
      { title: 'Methods', range: { start: 50, end: 500 } },
    ],
    unwritten: [],
    ...input,
  });

test('a question is found, but not one inside quotation marks or an address', () => {
  assert.equal(
    questionIn('I can shorten this. Which sample did you use? Say so.'),
    'Which sample did you use?'
  );
  assert.equal(questionIn('Is p < 0.05 meant?'), 'Is p < 0.05 meant?');
  assert.equal(questionIn('Cut “Why does it matter?” from the title.'), null);
  assert.equal(questionIn('See https://example.org/?q=1 for more.'), null);
  assert.equal(questionIn('Closing this thread.'), null);
});

test('questions come before errors, suggestions, edits and writing', () => {
  const items = list({
    threads: [
      thread('s', 10, 'Cut the second clause. It repeats the first.'),
      thread('q', 90, 'Which year was this?'),
      thread('r', 80, 'Too long.', { author: 'reviewer', name: 'Ann' }),
      thread('p', 70, 'Add it', {
        section: { title: 'Limits', about: '', level: 1 },
      }),
    ],
    changes: [change('a', 20), change('a', 30), change('b', 40)],
    diagnostics: [
      error(60, 'Missing }'),
      { ...error(5, 'hm'), severity: 'warning' },
    ],
    unwritten: [{ title: 'Results', range: { start: 200, end: 210 } }],
  });
  assert.deepEqual(
    items.map((i) => [i.kind, i.title, i.place]),
    [
      ['question', 'Which year was this?', 'Methods'],
      ['error', 'Missing }', 'Methods'],
      ['review', 'Too long.', 'Methods'],
      ['suggestion', 'Cut the second clause.', 'Front matter'],
      ['section', 'New section: Limits', 'Methods'],
      ['edits', '2 edits to accept or reject', 'Front matter'],
      ['unwritten', 'Write “Results”', 'Methods'],
    ]
  );
  assert.match(items[2].why, /^Ann /);
  assert.deepEqual(items[5].groups, ['a', 'b']);
  assert.deepEqual(
    needsAnswer(items).map((i) => i.thread),
    ['q', 'r', 's', 'p']
  );
});

test('what is settled, or waits for the assistant, is left out', () => {
  const done = thread('d', 1, 'Shorter?');
  const edited = thread('e', 2, 'Cut this.');
  edited.messages.push({ author: 'assistant', text: 'Done.', at: 2, edits: 1 });
  const answered = thread('a', 3, 'Which year?');
  answered.messages.push({ author: 'you', text: '1998', at: 2 });
  const over = thread('o', 6, 'Cut this?', { author: 'you' });
  over.messages.push({
    author: 'assistant',
    text: 'Fine. Anything else?',
    at: 2,
    done: true,
  });
  const input = {
    threads: [
      over,
      { ...done, status: 'resolved' as const },
      edited,
      answered,
      thread('mine', 4, 'Check this?', { author: 'you' }),
      thread('added', 5, 'Add', {
        section: { title: 'T', about: '', level: 1, added: true },
      }),
    ],
  };
  assert.deepEqual(list({ ...input, busy: new Set(['a']) }), []);
  // Answered, and the assistant isn't at work: still to approve or reject.
  assert.deepEqual(
    list(input).map((i) => [i.thread, i.kind]),
    [['a', 'suggestion']]
  );
});

test('a comment whose text is gone goes last of its kind, with no place', () => {
  const lost = thread('lost', 10, 'Why?');
  lost.anchor.end = lost.anchor.start;
  const items = list({ threads: [lost, thread('q', 90, 'When?')] });
  assert.deepEqual(
    items.map((i) => [i.thread, i.place]),
    [
      ['q', 'Methods'],
      ['lost', ''],
    ]
  );
});

test('errors are one entry, long titles are cut and like headings keep apart', () => {
  const range = { start: 60, end: 61 };
  const items = list({
    threads: [thread('q', 1, `${'word '.repeat(60)}?`)],
    diagnostics: [error(9, 'b'), error(3, 'a')],
    unwritten: [
      { title: 'Data', range },
      { title: 'Data', range },
    ],
  });
  assert.equal(items[0].title.length <= 140 && items[0].title.at(-1), '…');
  assert.equal(items[1].title, '2 errors in the LaTeX');
  assert.equal(items[1].range!.start, 3);
  assert.deepEqual(
    items.slice(2).map((i) => i.key),
    ['unwritten:Data', 'unwritten:Data:2']
  );
});

test('the top 3 follow a given order, skipping what is settled', () => {
  const items = list({
    threads: ['a', 'b', 'c', 'd'].map((id, i) => thread(id, i, 'Why?')),
  });
  const keys = (order?: string[]) =>
    topItems(items, order).map((i) => i.thread);
  assert.deepEqual(keys(), ['a', 'b', 'c']);
  assert.deepEqual(keys(['thread:d', 'thread:gone', 'thread:b']), [
    'd',
    'b',
    'a',
  ]);
});

test('stepping goes round, and on from one that was settled', () => {
  const items = list({
    threads: ['a', 'b', 'c'].map((id, i) => thread(id, i, 'Why?')),
  });
  const at = (key: string | null, by: 1 | -1, was?: number) =>
    step(items, key, by, was)?.thread;
  assert.equal(at('thread:a', 1), 'b');
  assert.equal(at('thread:c', 1), 'a');
  assert.equal(at('thread:a', -1), 'c');
  assert.equal(at(null, 1), 'a');
  // The one at 1 was settled: b is there now.
  assert.equal(at('gone', 1, 1), 'b');
  assert.equal(at('gone', -1, 1), 'a');
  assert.equal(at('gone', 1, 3), 'a');
  assert.equal(step([], null, 1), null);
});
