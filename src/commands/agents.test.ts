import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentsController, BROWSER, MemoryAgents, callArgs } from './agents.ts';
import { fakeHost } from './fake-host.ts';

const SRC = '\\section{A}\nEnergy flows.\n';

async function make(store = new MemoryAgents()) {
  const host = await fakeHost(SRC);
  let open: string | null = 'd1';
  let n = 0;
  const agents = new AgentsController({
    store,
    host,
    openDocumentId: () => open,
    newId: () => `id${++n}`,
    now: () => 1000 + n,
  });
  await agents.openDocument('d1');
  return {
    host,
    agents,
    store,
    async switchTo(id: string | null) {
      open = id;
      if (id) await agents.openDocument(id);
    },
    /** The document changes, and the controller hasn't heard yet. */
    slip: (id: string) => (open = id),
  };
}
const edit = { quote: 'flows', replacement: 'moves', intent: 'Plainer.' };

describe('what each agent may do (#92)', () => {
  test('nothing until the author allows it, for this document only', async () => {
    const { agents, switchTo } = await make();
    assert.equal(agents.access(BROWSER), 'none');
    assert.deepEqual(agents.commandsFor(BROWSER), []);
    const no = await agents.call(BROWSER, 'get_source');
    assert.ok(!no.ok && no.code === 'not-allowed');
    assert.match(no.message, /Assistant setup/);

    await agents.allow(BROWSER, 'read');
    assert.ok((await agents.call(BROWSER, 'get_source')).ok);
    const names = () => agents.commandsFor(BROWSER).map((c) => c.name);
    assert.ok(names().includes('check') && names().includes('search_items'));
    assert.ok(!names().includes('propose_edit'));
    await switchTo('d2');
    assert.equal(agents.access(BROWSER), 'none');
    assert.ok(!(await agents.call(BROWSER, 'get_source')).ok);
  });

  test('propose suggests and comments; edit changes the document and Zotero', async () => {
    const { agents, host } = await make();
    await agents.allow(BROWSER, 'propose');
    const names = () => agents.commandsFor(BROWSER).map((c) => c.name);
    assert.ok(names().includes('comment_add'));
    assert.ok(
      !names().includes('apply_edit') && !names().includes('zettel_create')
    );
    assert.ok((await agents.call(BROWSER, 'propose_edit', edit)).ok);
    assert.equal(host.suggested[0].by, 'Browser agent');
    assert.ok(
      !(await agents.call(BROWSER, 'zettel_create', { title: 'T' })).ok
    );
    // In Zotero too: a suggestion waits for the author.
    assert.ok(names().includes('suggest_fix') && !names().includes('item_add'));
    await agents.allow(BROWSER, 'edit');
    assert.ok((await agents.call(BROWSER, 'zettel_create', { title: 'T' })).ok);
  });

  test('what the assistant does in Zotero is in the log too', async () => {
    const { agents, switchTo } = await make();
    await agents.noteAssistant(
      'item_tag',
      { keys: ['ABCD2345'], tags: ['x'] },
      { ok: true, value: {} }
    );
    const [call] = agents.store.getState().calls;
    assert.equal(call.agent, 'The assistant');
    assert.equal(call.command, 'item_tag');
    await switchTo(null);
    await agents.noteAssistant('item_tag', {}, { ok: true, value: {} });
    assert.equal(agents.store.getState().calls.length, 1);
  });

  test('allowed again after a reload; forgotten with the document', async () => {
    const { agents, store } = await make();
    await agents.allow(BROWSER, 'propose');
    await agents.call(BROWSER, 'check');
    const again = (await make(store)).agents;
    assert.equal(again.access(BROWSER), 'propose');
    assert.equal(again.store.getState().calls.length, 1);
    await again.forget('d1');
    const after = (await make(store)).agents;
    assert.equal(after.access(BROWSER), 'none');
    assert.equal(after.store.getState().calls.length, 0);
  });

  test('switching document or taking the permission back stops a call under way', async () => {
    const { agents, host, slip } = await make();
    await agents.allow(BROWSER, 'propose');
    const cite = { ...edit, replacement: '\\cite{Rossi_wholes_2001}' };
    const one = agents.call(BROWSER, 'propose_edit', cite);
    slip('d2');
    assert.ok(!(await one).ok);
    slip('d1');
    const two = agents.call(BROWSER, 'propose_edit', cite);
    await agents.allow(BROWSER, 'read');
    assert.ok(!(await two).ok);
    assert.equal(host.source, SRC);
  });

  test('no document open, or an agent that was removed', async () => {
    const { agents, switchTo } = await make();
    const id = await agents.add('  Claude   Code ');
    assert.equal(agents.store.getState().agents.at(-1)!.name, 'Claude Code');
    await agents.allow(id, 'read');
    assert.ok((await agents.call(id, 'check')).ok);
    await agents.remove(id);
    assert.ok(!(await agents.call(id, 'check')).ok);
    await agents.remove(BROWSER); // Always there.
    assert.ok(agents.store.getState().agents.some((a) => a.id === BROWSER));
    await switchTo(null);
    const none = await agents.call(BROWSER, 'check');
    assert.ok(!none.ok && none.code === 'unavailable');
  });
});

describe('the call log', () => {
  test('every call: who, what, why, and how it went', async () => {
    const { agents } = await make();
    await agents.call(BROWSER, 'get_source');
    await agents.allow(BROWSER, 'propose');
    await agents.call(BROWSER, 'propose_edit', edit);
    await agents.call(BROWSER, 'propose_edit', {
      ...edit,
      quote: 'x'.repeat(900),
    });
    const { calls } = agents.store.getState();
    assert.deepEqual(
      calls.map((c) => [c.agent, c.command, c.intent, c.outcome]),
      [
        ['Browser agent', 'propose_edit', 'Plainer.', 'not-found'],
        ['Browser agent', 'propose_edit', 'Plainer.', 'ok'],
        ['Browser agent', 'get_source', '', 'not-allowed'],
      ]
    );
    assert.equal(calls[1].args.quote, 'flows');
    assert.equal((calls[0].args.quote as string).length, 301);
    assert.match(calls[0].message, /not found/);
    assert.equal(calls[1].changeId, 'g1');
    assert.equal(callArgs(calls[1]), 'quote: “flows”, replacement: “moves”');
    await agents.clearLog();
    assert.deepEqual(agents.store.getState().calls, []);
  });

  test('odd arguments are logged, not trusted; the log is bounded', async () => {
    const { agents, store } = await make();
    await agents.allow(BROWSER, 'read');
    await agents.call(BROWSER, 'check', 'nonsense');
    await agents.call(BROWSER, 'check', {
      spelling: true,
      a: { b: 'y'.repeat(900) },
    });
    const [deep, odd] = agents.store.getState().calls;
    assert.deepEqual(odd.args, { value: 'nonsense' });
    assert.ok(JSON.stringify(deep.args).length < 500);
    for (let i = 0; i < 510; i++) await agents.call(BROWSER, 'nope');
    assert.equal(agents.store.getState().calls.length, 500);
    assert.equal((await store.calls('d1')).length, 500);
  });
});
