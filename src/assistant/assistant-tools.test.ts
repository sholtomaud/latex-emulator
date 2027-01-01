import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AssistantTools, THREAD_TOOLS } from './assistant-tools.ts';
import type { ProposedEdit } from './edits.ts';
import { fakeHost } from '../commands/fake-host.ts';

const SRC = 'Energy is the currency. Energy flows. Emergy is memory.';

async function make(
  mayRead = true,
  scope?: () => { start: number; end: number } | null,
  editing = true
) {
  const proposed: ProposedEdit[] = [];
  const host = await fakeHost(SRC, {
    document: () => (mayRead ? { name: 'Paper', source: SRC } : null),
    scope,
  });
  const tools = new AssistantTools({
    ...host,
    role: () => 'chat',
    ...(editing ? { propose: (e: ProposedEdit) => proposed.push(e) } : {}),
  });
  return { tools, comments: host.comments, zotero: host.zoteroCalls, proposed };
}

const run = async (
  tools: AssistantTools,
  name: string,
  input: Record<string, unknown> = {}
) => tools.run({ id: 'c', name, input });

describe('the assistant’s tools (ADR 0025)', () => {
  test('offered: document, comment and Zotero tools, with JSON Schema parameters', async () => {
    const { tools } = await make();
    const names = tools.definitions().map((d) => d.name);
    for (const n of [
      'document_read',
      'comments_list',
      'comment_add',
      'comment_reply',
      'comment_resolve',
      'recall_papers',
      'search_items',
      'get_item',
      'get_annotations',
      'get_fulltext',
      'zettel_list',
      'zettel_get',
      'zettel_search',
      'zettel_create',
      'zettel_update',
      'zettel_link',
      'zettel_unlink',
      'zettel_tag',
    ])
      assert.ok(names.includes(n), n);
    for (const d of tools.definitions())
      assert.equal((d.parameters as { type: string }).type, 'object', d.name);
  });

  test('document_read: the source, numbered by line, only where the author allowed it', async () => {
    const { tools } = await make();
    const r = await run(tools, 'document_read');
    assert.equal(r.isError, undefined);
    assert.match(r.content, /^1\| Energy is the currency\./);
    const denied = await run((await make(false)).tools, 'document_read');
    assert.equal(denied.isError, true);
    assert.match(denied.content, /Let the assistant read this document/);
  });

  test('comment_add anchors to an exact quote; several matches need an occurrence', async () => {
    const { tools, comments } = await make();
    const one = await run(tools, 'comment_add', {
      quote: 'Emergy is memory',
      text: 'Cite Odum.',
    });
    assert.equal(one.isError, undefined);
    const [t] = comments.store.getState().threads;
    assert.deepEqual(t.anchor, {
      start: 38,
      end: 54,
      quote: 'Emergy is memory',
    });
    assert.equal(t.openedBy, 'assistant');
    assert.equal(t.messages[0].role, 'chat');

    const twice = await run(tools, 'comment_add', {
      quote: 'Energy',
      text: 'x',
    });
    assert.equal(twice.isError, true);
    assert.match(twice.content, /2 times/);
    const second = await run(tools, 'comment_add', {
      quote: 'Energy',
      text: 'Which energy?',
      occurrence: 2,
    });
    assert.equal(second.isError, undefined);
    assert.ok(
      comments.store.getState().threads.some((x) => x.anchor.start === 24)
    );

    const missing = await run(tools, 'comment_add', {
      quote: 'absent',
      text: 'x',
    });
    assert.equal(missing.isError, true);
    assert.match(missing.content, /not found/);
  });

  test('comments_list, reply, and resolve only its own threads', async () => {
    const { tools, comments } = await make();
    comments.startComment({ start: 0, end: 6 });
    await comments.addDraft('Define?'); // yours
    await run(tools, 'comment_add', { quote: 'Emergy', text: 'Cite.' });
    const list = JSON.parse((await run(tools, 'comments_list')).content);
    assert.deepEqual(
      list.threads.map((t: { quote: string; openedBy: string }) => [
        t.quote,
        t.openedBy,
      ]),
      [
        ['Energy', 'you'],
        ['Emergy', 'assistant'],
      ]
    );
    const [yours, mine] = list.threads;
    assert.equal(
      (
        await run(tools, 'comment_reply', {
          thread_id: yours.id,
          text: 'Capacity to do work.',
        })
      ).isError,
      undefined
    );
    const refused = await run(tools, 'comment_resolve', {
      thread_id: yours.id,
    });
    assert.equal(refused.isError, true);
    assert.match(refused.content, /only the author/);
    assert.equal(
      (await run(tools, 'comment_resolve', { thread_id: mine.id })).isError,
      undefined
    );
    assert.equal(
      comments.store.getState().threads.find((t) => t.id === mine.id)!.status,
      'resolved'
    );
    const unknown = await run(tools, 'comment_reply', {
      thread_id: 'nope',
      text: 'x',
    });
    assert.equal(unknown.isError, true);
  });

  test('comment tools need the author’s permission too: quotes are document text', async () => {
    const { tools } = await make(false);
    for (const name of ['comments_list', 'comment_add'])
      assert.equal(
        (await run(tools, name, { quote: 'Energy', text: 'x' })).isError,
        true,
        name
      );
  });

  test('Zotero tools go to the plugin; its answers and errors come back as results', async () => {
    const { tools, zotero } = await make(false);
    const made = await run(tools, 'zettel_create', { title: 'T' });
    assert.equal(made.isError, undefined);
    assert.deepEqual(JSON.parse(made.content), {
      zettel: { id: '1', key: 'K', title: 'T' },
    });
    const failed = await run(tools, 'zettel_get', { id: '9' });
    assert.equal(failed.isError, true);
    assert.equal(failed.content, 'Zotero: no zettel 9.');
    assert.deepEqual(
      zotero.map((z) => z.name),
      ['zettel_create', 'zettel_get']
    );
  });

  test('an unknown tool or arguments that weren’t JSON: an error result, not a crash', async () => {
    const { tools } = await make();
    assert.match((await run(tools, 'rm_rf')).content, /Unknown tool/);
    const bad = await run(tools, 'comment_add', {
      _invalidArguments: '{"quote":',
    });
    assert.equal(bad.isError, true);
    assert.match(bad.content, /not valid JSON/);
  });

  test('a reviewer’s comments stay in its paragraph: a quote elsewhere is dropped', async () => {
    // "Energy flows." is the paragraph (offsets 24–37).
    const { tools, comments } = await make(true, () => ({
      start: 24,
      end: 37,
    }));
    const out = await run(tools, 'comment_add', { quote: 'Energy', text: 'x' });
    assert.equal(out.isError, undefined);
    assert.equal(comments.store.getState().threads[0].anchor.start, 24);
    const away = await run(tools, 'comment_add', {
      quote: 'Emergy',
      text: 'x',
    });
    assert.equal(away.isError, true);
    assert.match(away.content, /not in the paragraph you are reviewing/);
    assert.equal(comments.store.getState().threads.length, 1);
  });

  test('a paragraph gone while it was being reviewed takes no comments', async () => {
    const { tools } = await make(true, () => null);
    const out = await run(tools, 'comment_add', { quote: 'Energy', text: 'x' });
    assert.equal(out.isError, true);
    assert.match(out.content, /paragraph has changed/);
  });
});

describe('proposing edits (ADR 0034)', () => {
  test('an exact quote becomes an edit for the author; the document is untouched', async () => {
    const { tools, proposed } = await make();
    const r = await run(tools, 'document_edit', {
      quote: 'flows',
      replacement: 'moves',
      reason: 'Plainer.',
    });
    assert.equal(r.isError, undefined);
    assert.match(r.content, /hasn’t decided/);
    assert.equal(r.edit, proposed[0]);
    assert.deepEqual(proposed, [
      {
        start: 31,
        end: 36,
        quote: 'flows',
        text: 'moves',
        reason: 'Plainer.',
        status: 'pending',
      },
    ]);
  });

  test('refused: not allowed to read, not found, ambiguous, nothing to change, bad arguments', async () => {
    const { tools, proposed } = await make();
    const why = async (input: Record<string, unknown>, t = tools) => {
      const r = await run(t, 'document_edit', input);
      assert.equal(r.isError, true);
      return r.content;
    };
    assert.match(
      await why(
        { quote: 'flows', replacement: 'x' },
        (await make(false)).tools
      ),
      /Let the assistant read/
    );
    assert.match(await why({ quote: 'nope', replacement: 'x' }), /not found/);
    assert.match(
      await why({ quote: 'Energy', replacement: 'x', line: 1 }),
      /2 times on line 1/
    );
    assert.match(await why({ quote: 'a', replacement: 'a' }), /same/);
    assert.match(await why({ quote: 'flows' }), /replacement is required/);
    assert.deepEqual(proposed, []);
  });

  test('a citation that exists nowhere is refused, with the closest references', async () => {
    const { tools, proposed } = await make();
    const cite = (key: string) =>
      run(tools, 'document_edit', {
        quote: 'Energy flows',
        replacement: `Energy flows \\citep{${key}}`,
      });
    const r = await cite('odum_environment_1996');
    assert.equal(r.isError, true);
    assert.match(
      r.content,
      /odum_environment_1996 is not in the references library or Zotero\. Closest: odum_environmental_1996 \(Odum 1996, “Environmental Accounting”\)/
    );
    assert.match(
      (await cite('offline_x_1990')).content,
      /Zotero couldn’t be searched/
    );
    assert.deepEqual(proposed, []);
    // In the library, or in Zotero: fine.
    assert.equal((await cite('odum_environmental_1996')).isError, undefined);
    assert.equal((await cite('Rossi_wholes_2001')).isError, undefined);
    assert.equal(proposed.length, 2);
  });

  test('a key already in the quoted text is the author’s: it isn’t checked', async () => {
    const { tools } = await make();
    const r = await run(tools, 'document_edit', {
      quote: '\\cite{mine} a',
      replacement: '\\cite{mine} b',
    });
    assert.match(r.content, /not found in the document/);
  });

  test('references_search gives the keys that can be cited', async () => {
    const { tools } = await make();
    const r = await run(tools, 'references_search', { query: 'odum 1996' });
    assert.deepEqual(JSON.parse(r.content).references, [
      {
        key: 'odum_environmental_1996',
        authors: 'Odum',
        year: '1996',
        title: 'Environmental Accounting',
      },
    ]);
    assert.match(
      (await run(tools, 'references_search', { query: 'nobody' })).content,
      /Try search_items/
    );
  });

  test('the chat can merge duplicates when asked, and only them', async () => {
    const { tools } = await make();
    const r = await run(tools, 'references_merge', {});
    assert.match(r.content, /has a work twice/);
  });

  test('the chat gets the reading and checking commands; the reviewer doesn’t', async () => {
    const names = (t: AssistantTools) => t.definitions().map((d) => d.name);
    const chat = names((await make()).tools);
    const reviewer = names((await make(true, undefined, false)).tools);
    const more = [
      'document_edit',
      'get_outline',
      'get_node',
      'check',
      'lookup_citation',
      'references_duplicates',
      'references_merge',
      'verify_doi',
      'section_suggest',
      'section_revise',
      'suggest_fix',
      'suggest_merge',
      'note_add',
      'item_tag',
      'collections_list',
      'collection_add',
      'item_add',
    ];
    assert.ok(reviewer.includes('recall_papers'));
    assert.deepEqual(
      chat.filter((n) => !reviewer.includes(n)).sort(),
      more.sort()
    );
    // Agents' own ways to change things aren't the chat's.
    for (const n of ['propose_edit', 'apply_edit', 'save_version'])
      assert.ok(!chat.includes(n), n);
    const r = await run((await make()).tools, 'check');
    assert.equal(JSON.parse(r.content).counts.error, 0);
  });

  test('remember notes what the author said, in the chat and in comments', async () => {
    const host = await fakeHost(SRC);
    const noted: unknown[] = [];
    const remember = async (text: string, replaces?: number) => {
      noted.push([text, replaces]);
      return replaces === 9 ? 'There is no note 9.' : null;
    };
    const has = (t: AssistantTools) =>
      t.definitions().some((d) => d.name === 'remember');
    const chat = new AssistantTools({
      ...host,
      role: () => 'chat',
      propose: () => {},
      remember,
    });
    const comment = new AssistantTools(
      { ...host, role: () => 'chat', remember },
      THREAD_TOOLS.reply
    );
    // Nobody is talking to the reviewer.
    const reviewer = new AssistantTools({
      ...host,
      role: () => 'review',
      remember,
    });
    assert.deepEqual([chat, comment, reviewer].map(has), [true, true, false]);
    const r = await run(comment, 'remember', { note: 'British spelling' });
    assert.match(r.content, /^Noted/);
    const bad = await run(chat, 'remember', { note: 'x', replaces: 9 });
    assert.deepEqual([bad.isError, bad.content], [true, 'There is no note 9.']);
    assert.deepEqual(noted, [
      ['British spelling', undefined],
      ['x', 9],
    ]);
  });

  test('the reviewer has no edit tool', async () => {
    const { tools } = await make(true, undefined, false);
    assert.ok(!tools.definitions().some((d) => d.name === 'document_edit'));
    const r = await run(tools, 'document_edit', {
      quote: 'flows',
      replacement: 'x',
    });
    assert.match(r.content, /Unknown tool/);
  });
});
