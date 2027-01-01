import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { THREAD_SYSTEM, answerThread, threadMessage } from './thread-run.ts';
import { AssistantTools, THREAD_TOOLS } from '../assistant-tools.ts';
import { fakeHost } from '../../commands/fake-host.ts';
import { addMessage, newThread } from '../../comments/threads.ts';

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\n\\section{System}\nIt runs.\n\\end{document}\n';
const quote = '\\section{System}';
const start = SOURCE.indexOf(quote);
const thread = addMessage(
  newThread({
    id: 't1',
    anchor: { start, end: start + quote.length, quote },
    author: 'assistant',
    text: 'Add a subsection on solvers.',
    at: 1,
  }),
  'you',
  'Approved: keep it short.',
  2
);
const cfg = {
  provider: 'local' as const,
  baseUrl: 'http://localhost:8080/v1',
  model: 'm',
};

type Turn = { text?: string; call?: { name: string; args: unknown } } | number;

function server(turns: Turn[]) {
  const bodies: {
    messages: { role: string; content: string }[];
    tools?: { function: { name: string } }[];
  }[] = [];
  const fetch = async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string));
    const t = turns.shift() ?? {};
    if (typeof t === 'number') return new Response('{}', { status: t });
    const delta = t.call
      ? {
          tool_calls: [
            {
              index: 0,
              id: `c${bodies.length}`,
              function: {
                name: t.call.name,
                arguments: JSON.stringify(t.call.args),
              },
            },
          ],
        }
      : { content: t.text ?? '' };
    return new Response(
      `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`
    );
  };
  return { fetch, bodies };
}

async function setUp(turns: Turn[]) {
  const s = server(turns);
  const host = await fakeHost(SOURCE);
  let edits = 0;
  let finished = false;
  const run = (ask: 'approve' | 'reply', signal?: AbortSignal) =>
    answerThread({
      cfg,
      ask,
      document: host.document()!,
      thread,
      tools: new AssistantTools(
        {
          ...host,
          document: () => host.document(),
          suggest: (e, by) => {
            edits++;
            return host.suggest(e, by);
          },
          finish: () => (finished = true),
        },
        THREAD_TOOLS[ask]
      ),
      edits: () => edits,
      finished: () => finished,
      fetch: s.fetch,
      signal: signal ?? new AbortController().signal,
    });
  return { s, host, run };
}

const EDIT: Turn = {
  call: {
    name: 'propose_edit',
    args: {
      quote: 'It runs.',
      place: 'after',
      replacement: '\n\n\\subsection{Solvers}\nIt solves.',
      intent: 'The approved subsection',
    },
  },
};

describe('the assistant at work in a comment (ADR 0083)', () => {
  test('approved: it changes the text and says what it did', async () => {
    const { s, host, run } = await setUp([EDIT, { text: 'Added 1.1.' }]);
    assert.deepEqual(await run('approve'), {
      text: 'Added 1.1.',
      edits: 1,
      error: '',
    });
    assert.match(host.source, /It runs\.\n\n\\subsection\{Solvers\}/);
    const [first] = s.bodies;
    assert.equal(first.messages[0].content, THREAD_SYSTEM);
    assert.match(first.messages[1].content, /has approved/);
    assert.match(first.messages[1].content, /keep it short/);
    assert.ok(first.messages[1].content.includes(SOURCE));
    const names = first.tools!.map((t) => t.function.name);
    assert.ok(names.includes('propose_edit') && names.includes('get_outline'));
    // It works in this comment only, and leaves Zotero as it is.
    for (const n of ['comment_add', 'comment_resolve', 'zettel_create'])
      assert.ok(!names.includes(n), n);
  });

  test('replied to: it can read, not edit', async () => {
    const { s, host, run } = await setUp([EDIT, { text: 'Because.' }]);
    assert.deepEqual(await run('reply'), {
      text: 'Because.',
      edits: 0,
      error: '',
    });
    assert.equal(host.source, SOURCE);
    assert.ok(
      !s.bodies[0].tools!.some((t) => t.function.name === 'propose_edit')
    );
    assert.match(s.bodies[0].messages[1].content, /has replied/);
  });

  test('it finishes with a comment by its tool, not by saying so', async () => {
    const said = await setUp([{ text: 'Closing this thread.' }]);
    assert.equal((await said.run('reply')).done, undefined);
    const finish: Turn = { call: { name: 'thread_finish', args: {} } };
    for (const text of ['Dropped.', '']) {
      const { run } = await setUp([finish, { text }]);
      assert.deepEqual(await run('reply'), {
        text: text || 'Nothing left to do here.',
        edits: 0,
        done: true,
        error: '',
      });
    }
  });

  test('a failure is reported, with the changes made before it', async () => {
    const failed = await (await setUp([500])).run('approve');
    assert.equal(failed.edits, 0);
    assert.match(failed.error, /500/);
    const after = await (await setUp([EDIT, 500])).run('approve');
    assert.equal(after.edits, 1);
    assert.match(after.error, /500/);
  });

  test('no words and no change is a failure; a change without words is said', async () => {
    const none = await (await setUp([{ text: ' ' }])).run('approve');
    assert.match(none.error, /no answer/);
    const quiet = await (await setUp([EDIT, { text: '' }])).run('approve');
    assert.deepEqual(quiet, {
      text: 'Done: see the tracked change.',
      edits: 1,
      error: '',
    });
  });

  test('a suggested section can be changed in reply; an approved one is written', () => {
    const section = { title: 'Solvers', about: 'How.', level: 2 };
    const doc = { name: 'P', source: SOURCE };
    const waiting = { ...thread, section };
    assert.match(
      threadMessage('reply', doc, waiting),
      /suggests a new section, thread_id t1: \{"title":"Solvers"/
    );
    assert.ok(THREAD_TOOLS.reply.has('section_revise'));
    const added = { ...thread, section: { ...section, added: true as const } };
    assert.doesNotMatch(threadMessage('approve', doc, added), /suggests a new/);
    assert.match(
      threadMessage('reply', doc, added, null, 'Told.'),
      /<\/document>\n\nTold\.\n\nThe thread is /
    );
  });

  test('the message names the place, also when its text is gone', () => {
    const at = (t = thread) =>
      threadMessage('reply', { name: 'P', source: SOURCE }, t);
    assert.match(at(), /line 3/);
    const gone = { ...thread, anchor: { start: 0, end: 0, quote: 'Old.' } };
    assert.match(at(gone), /no longer in the document/);
  });

  test('about a tracked change: it gets both wordings, and can offer another', async () => {
    const s = server([
      {
        call: {
          name: 'change_revise',
          args: { text: 'It hums.', reason: 'Softer' },
        },
      },
      { text: 'It now says “hums”.' },
    ]);
    const host = await fakeHost(SOURCE);
    const asked: string[][] = [];
    const change = {
      passage: () => ({ was: 'It walks.', now: 'It runs.' }),
      revise: (text: string, reason: string) => {
        asked.push([text, reason]);
        return null;
      },
    };
    const discussed = { ...thread, change: 'g1' };
    const r = await answerThread({
      cfg,
      ask: 'reply',
      document: host.document()!,
      thread: discussed,
      change: change.passage(),
      tools: new AssistantTools({ ...host, change }, THREAD_TOOLS.reply),
      edits: () => asked.length,
      fetch: s.fetch,
      signal: new AbortController().signal,
    });
    assert.equal(r.text, 'It now says “hums”.');
    assert.deepEqual(asked, [['It hums.', 'Softer']]);
    const message = s.bodies[0].messages[1].content;
    assert.match(message, /<before>\nIt walks\.\n<\/before>/);
    assert.match(message, /<now>\nIt runs\.\n<\/now>/);
    const names = s.bodies[0].tools!.map((t) => t.function.name);
    assert.ok(names.includes('change_revise'));
    assert.ok(!names.includes('propose_edit'));
  });

  test('another wording must cite what exists, and says why it can’t be made', async () => {
    const host = await fakeHost(SOURCE);
    let problem: string | null = null;
    const made: string[] = [];
    const tools = new AssistantTools(
      {
        ...host,
        change: {
          passage: () => ({ was: '', now: 'It runs.' }),
          revise: (text) => {
            if (!problem) made.push(text);
            return problem;
          },
        },
      },
      THREAD_TOOLS.reply
    );
    const revise = (text: string) =>
      tools.run({ id: 'c', name: 'change_revise', input: { text } });
    const invented = await revise('It runs \\citep{nobody_nothing_1999}.');
    assert.equal(invented.isError, true);
    assert.match(invented.content, /nobody_nothing_1999/);
    assert.equal((await revise('It hums.')).isError, undefined);
    problem = 'Settled.';
    assert.deepEqual(await revise('It sings.'), {
      content: 'Settled.',
      isError: true,
    });
    assert.deepEqual(made, ['It hums.']);
  });
});
