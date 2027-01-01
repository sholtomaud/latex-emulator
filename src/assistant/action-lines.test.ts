import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionLines, shownTools } from './action-lines.ts';
import type { ChatMessage, ToolCall } from './providers.ts';

type Done = [
  name: string,
  input: Record<string, unknown>,
  content: string,
  isError?: true,
];
function run(...done: Done[]) {
  const calls: ToolCall[] = done.map(([name, input], i) => ({
    id: `${i}`,
    name,
    input,
  }));
  return actionLines(
    calls,
    done.map(([name, , content, isError], i) => ({
      role: 'tool',
      callId: `${i}`,
      name,
      content,
      ...(isError ? { isError } : {}),
    }))
  );
}
const reply = (thread_id: string): Done => [
  'comment_reply',
  { thread_id, text: 'x' },
  'Replied.',
];

test('the same action in a row is one line, with its comments', () => {
  const lines = run(
    ['comments_list', {}, '{"threads":[]}'],
    reply('a'),
    reply('b'),
    reply('c'),
    ['comment_add', { quote: 'q' }, '{"thread_id":"d"}'],
    ['comment_resolve', { thread_id: 'a' }, 'Resolved.']
  );
  assert.deepEqual(
    lines.map((l) => [l.text, l.threads]),
    [
      ['Read the comments', []],
      ['Replied to 3 comments', ['a', 'b', 'c']],
      ['Added a comment', ['d']],
      ['Closed a comment', ['a']],
    ]
  );
  assert.equal(lines[1].raw.length, 6);
  assert.match(lines[1].raw[0], /^comment_reply\(/);
});

test('two replies in one comment are one comment', () => {
  assert.equal(run(reply('a'), reply('a'))[0].text, 'Replied to a comment');
});

test('reading in several ways is one line; changes are counted', () => {
  assert.deepEqual(
    run(
      ['get_outline', {}, '{}'],
      ['get_source', {}, '1| x'],
      ['propose_edit', {}, '{}'],
      ['propose_edit', {}, '{}']
    ).map((l) => l.text),
    ['Read the document', 'Suggested 2 changes']
  );
});

test('a failure is a line of its own and shows no id', () => {
  const lines = run(
    reply('a'),
    ['comment_reply', { thread_id: 'zz9' }, 'No comment thread zz9.', true],
    ['add_reference', {}, 'HTTP 500 {"x":1}', true]
  );
  assert.deepEqual(
    lines.map((l) => [l.text, l.failed]),
    [
      ['Replied to a comment', false],
      ['Couldn’t reply to a comment: it isn’t there any more', true],
      ['Couldn’t add a reference', true],
    ]
  );
  assert.ok(lines[2].raw[1].includes('HTTP 500'));
});

test('a tool it has no words for is named plainly', () => {
  assert.equal(run(['item_tag', {}, 'ok'])[0].text, 'Used “item tag”');
  assert.equal(run(['constructor', {}, 'ok'])[0].text, 'Used “constructor”');
});

test('an edit with its own card has no line, and a lost call still has one', () => {
  const m = {
    role: 'tool',
    callId: 'x',
    name: 'document_edit',
    content: 'Waiting',
  } as Extract<ChatMessage, { role: 'tool' }>;
  assert.deepEqual(
    actionLines([], [{ ...m, edit: {} as NonNullable<typeof m.edit> }]),
    []
  );
  assert.deepEqual(actionLines([], [m])[0].raw, ['document_edit', '→ Waiting']);
  const bad = { ...m, name: 'comment_add', content: 'not json' };
  assert.deepEqual(actionLines([], [bad])[0].threads, []);
});

test('why it failed, when the author can do something about it', () => {
  const failed = (content: string) =>
    run(['comment_add', {}, content, true])[0].text;
  assert.match(
    failed('The author hasn’t allowed you to read this document. Ask them.'),
    /: it may not read this document\. You can allow it/
  );
  assert.equal(
    failed('Zotero isn’t running. Open it.'),
    'Couldn’t add a comment: Zotero isn’t running. Open it.'
  );
});

test('rounds of tools with nothing said between are one run', () => {
  const says = (content: string, ...names: string[]): ChatMessage => ({
    role: 'assistant',
    content,
    toolCalls: names.map((name, i) => ({ id: `${name}${i}`, name, input: {} })),
  });
  const did = (name: string, edit?: object) =>
    ({
      role: 'tool',
      callId: `${name}0`,
      name,
      content: 'ok',
      ...(edit ? { edit } : {}),
    }) as ChatMessage;
  const shown = shownTools([
    { role: 'user', content: 'Go' },
    says('', 'get_outline'),
    did('get_outline'),
    says('', 'comment_reply'),
    did('comment_reply'),
    says('Now an edit.', 'document_edit'),
    did('document_edit', {}),
    says('', 'check'),
    did('check'),
    says('', 'get_node'),
  ]);
  assert.deepEqual(
    shown.map((s) => s.lines.map((l) => l.text)),
    [
      [],
      [],
      ['Read the document', 'Replied to a comment'],
      [],
      [],
      [],
      [],
      [],
      ['Checked the document'],
      [],
    ]
  );
  assert.deepEqual(
    shown.map((s) => s.hidden),
    [false, true, false, true, true, false, false, true, false, false]
  );
  assert.deepEqual(shown.at(-1)!.working, true);
});
