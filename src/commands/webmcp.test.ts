import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebMcpTools } from './webmcp.ts';
import type { ModelContext, WebMcpTool } from './webmcp.ts';
import { COMMANDS } from './commands.ts';

function browser() {
  const tools = new Map<string, WebMcpTool>();
  const context: ModelContext = {
    async registerTool(tool, { signal }) {
      if (tools.has(tool.name)) throw new Error(`duplicate ${tool.name}`);
      tools.set(tool.name, tool);
      signal.addEventListener('abort', () => tools.delete(tool.name));
    },
  };
  return { tools, context };
}
const only = (...names: string[]) =>
  COMMANDS.filter((c) => names.includes(c.name));

test('offers just the allowed commands, and takes them back', async () => {
  const { tools, context } = browser();
  const web = new WebMcpTools(context, async () => ({ ok: true, value: 1 }));
  web.offer([]);
  assert.equal(tools.size, 0);
  web.offer(only('check', 'propose_edit'));
  assert.deepEqual([...tools.keys()], ['check', 'propose_edit']);
  const check = tools.get('check')!;
  web.offer(only('check', 'propose_edit')); // The same: nothing is registered again.
  assert.equal(tools.get('check'), check);
  web.offer(only('check'));
  assert.deepEqual([...tools.keys()], ['check']);
  web.offer([]);
  assert.equal(tools.size, 0);
});

test('says what each does to the document, and that its text is untrusted', () => {
  const { tools, context } = browser();
  new WebMcpTools(context, async () => ({ ok: true, value: 1 })).offer(
    only('check', 'propose_edit', 'apply_edit')
  );
  const hints = (n: string) => tools.get(n)!.annotations;
  assert.deepEqual(hints('check'), {
    readOnlyHint: true,
    untrustedContentHint: true,
    consequentialHint: false,
  });
  assert.equal(hints('propose_edit').readOnlyHint, false);
  assert.equal(hints('apply_edit').consequentialHint, true);
  assert.equal(tools.get('check')!.inputSchema.type, 'object');
});

test('results are text or JSON; a refusal is an answer the agent can read', async () => {
  const { tools, context } = browser();
  const asked: unknown[] = [];
  const answers = [
    { ok: true, value: 'plain' },
    { ok: true, value: { a: 1 } },
    { ok: false, code: 'stale', message: 'Read it again.' },
  ] as const;
  const web = new WebMcpTools(context, async (name, args) => {
    asked.push([name, args]);
    return answers[asked.length - 1];
  });
  web.offer(only('check'));
  const run = () => tools.get('check')!.execute({ spelling: true });
  assert.equal(await run(), 'plain');
  assert.equal(await run(), '{"a":1}');
  assert.deepEqual(JSON.parse(await run()), {
    error: { code: 'stale', message: 'Read it again.' },
  });
  assert.deepEqual(asked[0], ['check', { spelling: true }]);
});

test('a browser that refuses a tool doesn’t break the app', async () => {
  const web = new WebMcpTools(
    { registerTool: () => Promise.reject(new Error('no')) },
    async () => ({ ok: true, value: 1 })
  );
  web.offer(only('check'));
  const thrower = new WebMcpTools(
    {
      registerTool() {
        throw new TypeError('bad');
      },
    },
    async () => ({ ok: true, value: 1 })
  );
  thrower.offer(only('check'));
  await new Promise((r) => setTimeout(r));
});
