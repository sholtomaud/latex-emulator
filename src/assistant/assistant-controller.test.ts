import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSISTANT_OFF,
  AssistantController,
  MemoryChats,
} from './assistant-controller.ts';
import { KeyStore } from './key-store.ts';
import { SYSTEM_PROMPT } from './context.ts';
import type { ProposedEdit } from './edits.ts';
import type { ChatMessage, ProviderId } from './providers.ts';

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

/** A fetch that streams these OpenAI-style deltas, and records requests. */
function server(
  replies: (string[] | { status: number; body: string })[] = [],
  sent: Sent[] = []
) {
  const fetch = async (url: string, init: RequestInit) => {
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : null,
    });
    const reply = replies.shift() ?? ['ok'];
    if (!Array.isArray(reply)) return new Response(reply.body, reply);
    if (url.endsWith('/models'))
      return new Response(
        JSON.stringify({ data: reply.map((id) => ({ id })) }),
        { status: 200 }
      );
    const signal = init.signal;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        const next = reply.shift();
        if (next === undefined) {
          c.enqueue(enc.encode('data: [DONE]\n\n'));
          c.close();
          return;
        }
        if (next === '<wait>') {
          await new Promise<void>((resolve) =>
            signal?.addEventListener('abort', () => resolve())
          );
          c.error(new DOMException('Aborted', 'AbortError'));
          return;
        }
        c.enqueue(
          enc.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: next } }] })}\n\n`
          )
        );
      },
    });
    return new Response(body, { status: 200 });
  };
  return { fetch, sent };
}

function make(
  replies?: Parameters<typeof server>[0],
  prefs = new Map<string, string>(),
  told?: () => string
) {
  const s = server(replies);
  const chats = new MemoryChats();
  const keys = new KeyStore(null);
  const c = new AssistantController({
    fetch: s.fetch,
    chats,
    keys,
    readPref: (k) => prefs.get(k) ?? null,
    writePref: (k, v) => void prefs.set(k, v),
    told,
  });
  return { c, sent: s.sent, chats, keys, prefs };
}

const localSetup = (c: AssistantController) => c.setProvider('local');

describe('AssistantController', () => {
  test('sending streams the reply into the conversation and saves it with the document', async () => {
    const { c, sent, chats } = make([['Use ', '\\emph.']]);
    localSetup(c);
    await c.openDocument('d1', 'Thesis');
    const states: string[] = [];
    c.store.addEventListener('change', () =>
      states.push(c.store.getState().messages.at(-1)?.content ?? '')
    );
    await c.send('How do I italicise?', 'source');
    const s = c.store.getState();
    assert.deepEqual(s.messages, [
      { role: 'user', content: 'How do I italicise?' },
      {
        role: 'assistant',
        content: 'Use \\emph.',
        provider: 'local',
        model: '',
      },
    ]);
    assert.equal(s.streaming, false);
    assert.equal(s.error, '');
    // The reply grew piece by piece.
    assert.ok(states.includes('Use '));
    // Not allowed to read the document: only the instructions are sent.
    assert.equal(sent[0].url, 'http://localhost:8080/v1/chat/completions');
    const messages = sent[0].body!.messages as { content: string }[];
    assert.equal(messages[0].content, SYSTEM_PROMPT);
    assert.deepEqual(await chats.get('d1'), s.messages);
  });

  test('a document the assistant may read is sent with the instructions', async () => {
    const { c, sent, prefs } = make([['A'], ['B']]);
    localSetup(c);
    await c.openDocument('d1', 'Thesis');
    c.allowReading(true);
    assert.equal(c.store.getState().mayRead, true);
    await c.send('Q', '\\section{X}');
    assert.match(
      (sent[0].body!.messages as { content: string }[])[0].content,
      /<document name="Thesis">\n\\section\{X\}/
    );
    // Remembered per document.
    assert.deepEqual(
      JSON.parse(prefs.get('assistant-settings')!).readDocuments,
      ['d1']
    );
    await c.openDocument('d2', 'Other');
    assert.equal(c.store.getState().mayRead, false);
    await c.send('Q', 'secret');
    assert.doesNotMatch(
      (sent[1].body!.messages as { content: string }[])[0].content,
      /secret/
    );
    await c.openDocument('d1', 'Thesis');
    c.allowReading(false);
    assert.deepEqual(
      JSON.parse(prefs.get('assistant-settings')!).readDocuments,
      []
    );
  });

  test('"Suggest as I type" is per document, only where the assistant may read, with its own model', async () => {
    const { c, keys } = make([]);
    await c.openDocument('d1', 'Thesis');
    c.setSuggesting(true);
    assert.equal(c.store.getState().suggesting, false);
    c.allowReading(true);
    c.setSuggesting(true);
    assert.equal(c.store.getState().suggesting, true);
    await c.openDocument('d2', 'Other');
    assert.equal(c.store.getState().suggesting, false);
    await c.openDocument('d1', 'Thesis');
    assert.equal(c.store.getState().suggesting, true);
    // Claude needs a key; suggestions use a fast model unless one is set.
    assert.match(c.suggestProblem()!, /needs an API key/);
    await keys.set('anthropic', 'k', false);
    assert.equal(c.suggestProblem(), null);
    assert.equal(c.suggestConfig().model, 'claude-haiku-5-5');
    c.setSuggestModel('anthropic', ' claude-opus-5-6 ');
    assert.equal(c.suggestConfig().model, 'claude-opus-5-6');
    // Elsewhere, the chat's model.
    c.setProvider('local');
    c.setModel('local', 'qwen');
    assert.equal(c.suggestConfig().model, 'qwen');
    c.allowReading(false);
    assert.equal(c.store.getState().suggesting, false);
    assert.match(c.suggestProblem()!, /read this document/);
    c.allowReading(true);
    assert.equal(c.store.getState().suggesting, false);
  });

  test('what the author has told it goes with a question, only where it may read', async () => {
    const { c, sent } = make([['A'], ['B']], undefined, () => 'Told.');
    localSetup(c);
    await c.openDocument('d1', 'Thesis');
    await c.send('Q', 'text');
    c.allowReading(true);
    await c.send('Q', 'text');
    assert.doesNotMatch(JSON.stringify(sent[0].body), /Told/);
    assert.match(JSON.stringify(sent[1].body), /Told\./);
  });

  test('checking in is per document, off by default, and stops when reading does', async () => {
    const { c, prefs } = make([]);
    await c.openDocument('d1', 'Thesis');
    c.setCheckingIn(true);
    assert.equal(c.store.getState().checkingIn, false);
    c.allowReading(true);
    assert.equal(c.store.getState().checkingIn, false);
    c.setCheckingIn(true);
    assert.equal(c.store.getState().checkingIn, true);
    await c.openDocument('d2', 'Other');
    assert.equal(c.store.getState().checkingIn, false);
    await c.openDocument('d1', 'Thesis');
    c.allowReading(false);
    assert.equal(c.store.getState().checkingIn, false);
    assert.deepEqual(
      JSON.parse(prefs.get('assistant-settings')!).checkInDocuments,
      []
    );
  });

  test('"Review as I write" is per document, and only where the assistant may read', async () => {
    const { c, prefs } = make([]);
    await c.openDocument('d1', 'Thesis');
    c.setReviewing(true);
    assert.equal(c.store.getState().reviewing, false);
    c.allowReading(true);
    c.setReviewing(true);
    assert.equal(c.store.getState().reviewing, true);
    assert.deepEqual(
      JSON.parse(prefs.get('assistant-settings')!).reviewDocuments,
      ['d1']
    );
    await c.openDocument('d2', 'Other');
    assert.equal(c.store.getState().reviewing, false);
    await c.openDocument('d1', 'Thesis');
    assert.equal(c.store.getState().reviewing, true);
    // No longer allowed to read: no longer reviewing either.
    c.allowReading(false);
    assert.equal(c.store.getState().reviewing, false);
    assert.deepEqual(
      JSON.parse(prefs.get('assistant-settings')!).reviewDocuments,
      []
    );
    c.allowReading(true);
    assert.equal(c.store.getState().reviewing, false);
    c.setReviewing(true);
    c.setReviewing(false);
    assert.equal(c.store.getState().reviewing, false);
  });

  test('the reviewer says why it can’t run: reading, a key, tools', async () => {
    const keys = new KeyStore(null);
    const c = new AssistantController({
      fetch: async () => new Response(''),
      chats: new MemoryChats(),
      keys,
      readPref: () => null,
      writePref: () => {},
      tools: { definitions: () => [], run: async () => ({ content: '' }) },
    });
    await c.openDocument('d1', 'Thesis');
    assert.match(c.reviewProblem()!, /Let the assistant read this document/);
    assert.match(c.commentProblem()!, /Let the assistant read this document/);
    c.allowReading(true);
    assert.match(c.reviewProblem()!, /Claude \(Anthropic\) needs an API key/);
    assert.match(c.commentProblem()!, /needs an API key/);
    await keys.set('anthropic', 'sk-ant-x', false);
    assert.equal(c.reviewProblem(), null);
    assert.equal(c.commentProblem(), null);
    c.setToolsEnabled('anthropic', false);
    assert.match(
      c.reviewProblem()!,
      /reviewer needs tools: turn them on for Claude \(Anthropic\) in Assistant setup/
    );
    assert.match(c.commentProblem()!, /needs tools to work in comments/);
  });

  test('each document keeps its own conversation', async () => {
    const { c } = make([['one'], ['two']]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    await c.send('first', '');
    await c.openDocument('d2', 'B');
    assert.deepEqual(c.store.getState().messages, []);
    await c.send('second', '');
    await c.openDocument('d1', 'A');
    assert.equal(c.store.getState().messages[1].content, 'one');
    await c.clear();
    assert.deepEqual(c.store.getState().messages, []);
    await c.openDocument('d1', 'A');
    assert.deepEqual(c.store.getState().messages, []);
  });

  test('a provider that needs a key says so instead of sending', async () => {
    const { c, sent, keys } = make([['hi']]);
    await c.openDocument('d1', 'A');
    await c.send('Q', '');
    assert.match(
      c.store.getState().error,
      /Claude \(Anthropic\) needs an API key/
    );
    assert.equal(sent.length, 0);
    // The question is kept, so it can be sent again.
    assert.deepEqual(c.store.getState().messages, []);
    assert.equal(c.store.getState().draft, 'Q');
    await keys.set('anthropic', 'sk', false);
    assert.equal(c.store.getState().error, '');
  });

  test('errors are shown and the unanswered question is kept for a retry', async () => {
    const { c } = make([
      { status: 401, body: '{"error":{"message":"bad key"}}' },
    ]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    await c.send('Q', '');
    const s = c.store.getState();
    assert.match(s.error, /HTTP 401: bad key/);
    assert.deepEqual(s.messages, []);
    assert.equal(s.draft, 'Q');
    assert.equal(s.streaming, false);
  });

  test('Stop keeps what has arrived', async () => {
    const { c } = make([['part', '<wait>']]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    const sending = c.send('Q', '');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(c.store.getState().streaming, true);
    c.stop();
    await sending;
    const s = c.store.getState();
    assert.equal(s.streaming, false);
    assert.equal(s.error, '');
    assert.deepEqual(s.messages.at(-1), {
      role: 'assistant',
      content: 'part\n\n[Stopped.]',
      provider: 'local',
      model: '',
    });
  });

  test('blank messages and a second send while streaming are ignored', async () => {
    const { c, sent } = make([['x', '<wait>']]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    await c.send('   ', '');
    assert.equal(sent.length, 0);
    const first = c.send('Q', '');
    await new Promise((r) => setTimeout(r, 10));
    await c.send('Again', '');
    assert.equal(sent.length, 1);
    c.stop();
    await first;
  });

  test('provider, model and local server address are remembered', () => {
    const prefs = new Map<string, string>();
    const { c } = make([], prefs);
    c.setProvider('gemini');
    c.setModel('gemini', 'gemini-x');
    assert.equal(c.setLocalBaseUrl('http://127.0.0.1:9000/v1'), null);
    assert.match(c.setLocalBaseUrl('https://evil.example')!, /this computer/);
    const again = make([], prefs).c;
    const s = again.store.getState().settings;
    assert.equal(s.provider, 'gemini');
    assert.equal(s.models.gemini, 'gemini-x');
    assert.equal(s.localBaseUrl, 'http://127.0.0.1:9000/v1');
    assert.equal(again.config('gemini').model, 'gemini-x');
    // No model chosen: the provider's default.
    assert.equal(again.config('anthropic').model, 'claude-opus-5-5');
    assert.equal(again.config('local').baseUrl, 'http://127.0.0.1:9000/v1');
  });

  test('loading models and testing a connection report what happened', async () => {
    const { c, sent } = make([
      ['qwen3-4b', 'gemma'],
      { status: 503, body: '' },
      ['hello'],
    ]);
    assert.deepEqual(await c.loadModels('local'), ['qwen3-4b', 'gemma']);
    assert.equal(sent[0].url, 'http://localhost:8080/v1/models');
    await assert.rejects(c.loadModels('local'), /HTTP 503/);
    assert.equal(
      await c.testConnection('local'),
      'Connected: the model replied “hello”.'
    );
    assert.match(await c.testConnection('anthropic'), /needs an API key/);
  });

  test('a selection attached to a question is sent with it, once, even without access to the document', async () => {
    const { c, sent } = make([['A'], ['B']]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    let focus = 0;
    c.store.addEventListener('focus-composer', () => focus++);
    const ex = { text: '\\section{X}', startLine: 3, endLine: 3 };
    c.attach(ex, { focus: true });
    assert.deepEqual(c.store.getState().attachment, ex);
    assert.equal(focus, 1);
    await c.send('Better title?', 'whole source');
    const messages = sent[0].body!.messages as { content: string }[];
    assert.match(messages.at(-1)!.content, /^About line 3 of my document:/);
    assert.match(messages.at(-1)!.content, /Better title\?$/);
    // The document itself is still not sent.
    assert.doesNotMatch(messages[0].content, /whole source/);
    // Shown in the conversation as sent; the attachment is used up.
    assert.match(c.store.getState().messages[0].content, /\\section\{X\}/);
    assert.equal(c.store.getState().attachment, null);
    await c.send('Next', '');
    assert.equal(
      (sent[1].body!.messages as { content: string }[]).at(-1)!.content,
      'Next'
    );
  });

  test('a failed send keeps the attachment; removing it or switching document drops it', async () => {
    const { c } = make([{ status: 500, body: '' }]);
    localSetup(c);
    await c.openDocument('d1', 'A');
    const ex = { text: 'x', startLine: 1, endLine: 1 };
    c.attach(ex);
    await c.send('Q', '');
    assert.deepEqual(c.store.getState().attachment, ex);
    assert.equal(c.store.getState().draft, 'Q');
    c.attach(null);
    assert.equal(c.store.getState().attachment, null);
    c.attach(ex);
    await c.openDocument('d2', 'B');
    assert.equal(c.store.getState().attachment, null);
    // An empty selection attaches nothing.
    c.attach({ text: '  ', startLine: 1, endLine: 1 });
    assert.equal(c.store.getState().attachment, null);
  });
});

describe('proposed edits and citations in the conversation (ADR 0034)', () => {
  const edit = (): ProposedEdit => ({
    start: 0,
    end: 1,
    quote: 'a',
    text: 'b',
    reason: '',
    status: 'pending',
  });
  const proposal = (e: ProposedEdit): ChatMessage => ({
    role: 'tool',
    callId: 'c1',
    name: 'document_edit',
    content: 'Proposed.',
    edit: e,
  });

  function withEdits(replies: string[][] = []) {
    const s = server(replies);
    const chats = new MemoryChats();
    const opened: ProposedEdit[][] = [];
    const checked: string[] = [];
    const c = new AssistantController({
      fetch: s.fetch,
      chats,
      keys: new KeyStore(null),
      readPref: () => null,
      writePref: () => {},
      edits: { open: (e) => opened.push(e) },
      checkCitations: (latex) => checked.push(latex),
    });
    c.setProvider('local');
    return { c, chats, opened, checked, sent: s.sent };
  }

  test('a conversation opened again brings its edits; another document drops them', async () => {
    const { c, chats, opened } = withEdits();
    const e = edit();
    await chats.put('d1', [proposal(e)]);
    await c.openDocument('d1', 'A');
    assert.deepEqual(opened, [[], [e]]);
    await c.openDocument('d2', 'B');
    assert.deepEqual(opened.at(-1), []);
  });

  test('what became of an edit is kept, and the model hears of it, but not of the edit’s own record', async () => {
    const { c, chats, sent } = withEdits([['Fine.']]);
    const e = edit();
    await chats.put('d1', [
      { role: 'user', content: 'Q' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'c1', name: 'document_edit', input: {} }],
      },
      proposal(e),
    ]);
    await c.openDocument('d1', 'A');
    e.status = 'dismissed';
    c.editSettled(e);
    assert.match((await chats.get('d1'))!.at(-1)!.content, /dismissed it/);
    c.editSettled(edit()); // Not in this conversation: nothing happens.
    await c.send('Next', '');
    assert.deepEqual(
      (sent[0].body!.messages as { role: string }[]).find(
        (m) => m.role === 'tool'
      ),
      {
        role: 'tool',
        tool_call_id: 'c1',
        content: 'Proposed, and the author dismissed it.',
      }
    );
  });

  test('citations are checked in the code a reply suggests, once it has arrived', async () => {
    const { c, checked } = withEdits([
      ['See \\cite{prose}.\n```latex\n\\cite{a', '_b}\n```\n'],
    ]);
    await c.openDocument('d1', 'A');
    await c.send('Q', '');
    assert.deepEqual(checked, ['\\cite{a_b}']);
  });
});

describe('who wrote what (ADR 0040)', () => {
  test('each reply is kept with its provider and model, and none is sent', async () => {
    const { c, sent, chats } = make([['One'], ['Two']]);
    localSetup(c);
    c.setModel('local', 'qwen');
    await c.openDocument('d1', 'Thesis');
    await c.send('Hi', '');
    c.setModel('local', 'llama');
    await c.send('Again', '');
    const by = (model: string) => ({ provider: 'local', model });
    assert.deepEqual(c.offered(), [
      { text: 'Two', by: by('llama') },
      { text: 'One', by: by('qwen') },
    ]);
    assert.deepEqual((await chats.get('d1'))![1], {
      role: 'assistant',
      content: 'One',
      ...by('qwen'),
    });
    assert.deepEqual((sent[1].body!.messages as unknown[])[2], {
      role: 'assistant',
      content: 'One',
    });
  });

  test('a proposed edit is by the model whose reply called the tool', async () => {
    const { c, chats } = make();
    const edit: ProposedEdit = {
      start: 0,
      end: 1,
      quote: 'a',
      text: 'b',
      reason: '',
      status: 'pending',
    };
    const reply = { role: 'assistant' as const, content: '' };
    await chats.put('d1', [
      { role: 'user', content: 'x' },
      { ...reply, provider: 'gemini', model: 'g' },
      { role: 'tool', callId: '1', name: 'document_edit', content: '', edit },
      reply,
    ]);
    await c.openDocument('d1', 'Thesis');
    assert.deepEqual(c.sourceOf(edit), { provider: 'gemini', model: 'g' });
    // Not in this conversation, or from before models were kept.
    assert.equal(c.sourceOf({ ...edit }), null);
    assert.deepEqual(c.offered(), [
      { text: '', by: null },
      { text: 'b', by: { provider: 'gemini', model: 'g' } },
      { text: '', by: { provider: 'gemini', model: 'g' } },
    ]);
  });
});

describe('an organisation’s policy (ADR 0065)', () => {
  const limited = (providers: ProviderId[]) => {
    const s = server();
    const c = new AssistantController({
      fetch: s.fetch,
      chats: new MemoryChats(),
      keys: new KeyStore(null),
      readPref: () => null,
      writePref: () => {},
      limits: { providers, localServers: [], azureResources: [] },
    });
    return { c, sent: s.sent };
  };

  test('a provider it doesn’t allow isn’t asked', async () => {
    const { c, sent } = limited(['local']);
    assert.equal(c.store.getState().settings.provider, 'local');
    assert.equal(c.providerProblem('local'), null);
    c.setProvider('anthropic');
    await c.openDocument('d1', 'Thesis');
    await c.send('Hello', '');
    assert.match(c.store.getState().error, /doesn’t allow Claude/);
    assert.match(await c.testConnection('anthropic'), /doesn’t allow/);
    assert.deepEqual(sent, []);
  });

  test('with none allowed the assistant is off', async () => {
    const { c, sent } = limited([]);
    await c.openDocument('d1', 'Thesis');
    c.allowReading(true);
    await c.send('Hello', '');
    assert.equal(c.store.getState().error, ASSISTANT_OFF);
    assert.equal(c.suggestProblem(), ASSISTANT_OFF);
    assert.equal(c.reviewProblem(), ASSISTANT_OFF);
    assert.deepEqual(sent, []);
  });
});

test('Azure OpenAI: the resource and deployment first, then its v1 API with the key', async () => {
  const s = server();
  const prefs = new Map<string, string>();
  const keys = new KeyStore(null);
  const c = new AssistantController({
    fetch: s.fetch,
    chats: new MemoryChats(),
    keys,
    readPref: (k) => prefs.get(k) ?? null,
    writePref: (k, v) => void prefs.set(k, v),
  });
  assert.match(c.providerProblem('azure')!, /API key/);
  await keys.set('azure', 'secret', false);
  assert.match(c.providerProblem('azure')!, /resource’s address/);
  assert.match(c.setAzureBaseUrl('https://evil.example')!, /endpoint/);
  assert.equal(c.setAzureBaseUrl('https://uni.openai.azure.com/'), null);
  assert.match(c.providerProblem('azure')!, /name of a deployment/);
  c.setModel('azure', 'our-gpt');
  assert.equal(c.providerProblem('azure'), null);
  await c.testConnection('azure');
  assert.equal(
    s.sent[0].url,
    'https://uni.openai.azure.com/openai/v1/chat/completions'
  );
});
