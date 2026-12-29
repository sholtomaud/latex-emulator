import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { CommandResult } from '../commands/command.ts';
import { BridgeClient } from './client.ts';
import type { BridgeStatus } from './client.ts';
import type { Keychain } from './keychain.ts';
import { readState, start } from './main.ts';

/** The app's client and agents against the real bridge, over HTTP. */

const ORIGIN = 'http://localhost:5173';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'));
let file = '';
let bridge: Awaited<ReturnType<typeof start>>;
let said: string[] = [];
let clients: BridgeClient[] = [];
let n = 0;
/** The system's, stood in for: a test must not touch the real one. */
let keychain: Keychain | null = null;

const run = async (port = 0) => {
  said = [];
  bridge = await start({
    file,
    port,
    say: (t) => said.push(t),
    waits: { poll: 150, app: 200, call: 400 },
    keychain,
  });
};
beforeEach(async () => {
  file = path.join(dir, String(n++), 'bridge.json');
  await run();
});
afterEach(async () => {
  for (const c of clients) c.disconnect();
  clients = [];
  await bridge.close();
});

const code = () =>
  said.findLast((s) => /\d{3} \d{3}/.test(s))!.match(/\d{3} \d{3}/)![0];
const url = (p: string) => `http://127.0.0.1:${bridge.port}${p}`;
const until = async (ok: () => boolean) => {
  for (let i = 0; !ok(); i++) {
    if (i > 200) throw new Error('never happened');
    await new Promise((r) => setTimeout(r, 10));
  }
};

type Call = (
  agent: string,
  name: string,
  args: unknown
) => Promise<CommandResult>;

/** A tab of the app; fetch as a browser would send it, with its origin. */
function tab(call: Call, id = 'tab', now = () => 1) {
  const statuses: BridgeStatus[] = [];
  const client = new BridgeClient({
    fetch: (to, init) =>
      fetch(to, {
        ...init,
        headers: { ...(init?.headers as object), Origin: ORIGIN },
      }),
    url: url('/app'),
    tab: id,
    call,
    status: (s) => statuses.push(s),
    now,
    retry: 20,
  });
  clients.push(client);
  return { client, statuses, state: () => statuses.at(-1)?.state };
}

/** Pair a tab, add an agent, and wait until it listens. */
async function connected(call: Call = async () => ({ ok: true, value: {} })) {
  const app = tab(call);
  const paired = await app.client.pair(code(), []);
  assert.ok(paired.ok);
  app.client.connect(paired.token);
  await until(() => app.state() === 'connected');
  const agent = (await app.client.addAgent('Claude Code'))!;
  return { ...app, agent, token: paired.token };
}

const rpc = (
  token: string,
  body: unknown,
  headers: Record<string, string> = {}
) =>
  fetch(url('/mcp'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const ask = async (token: string, method: string, params?: object) =>
  (await rpc(token, { jsonrpc: '2.0', id: 1, method, params })).json();
/** As the 2026-07-28 revision sends it. */
const modern = (
  token: string,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {}
) =>
  rpc(
    token,
    {
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    },
    {
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': method,
      ...(typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}),
      ...headers,
    }
  );

describe('pairing', () => {
  it('takes the code from the terminal, and keeps only hashes', async () => {
    const { token, agent } = await connected();
    const kept = fs.readFileSync(file, 'utf8');
    assert.ok(!kept.includes(token) && !kept.includes(agent.token));
    if (process.platform !== 'win32')
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  });

  it('gives up after five wrong codes', async () => {
    const right = code();
    const wrong = right === '000 000' ? '000 001' : '000 000';
    const { client } = tab(async () => ({ ok: true, value: 1 }));
    for (let i = 0; i < 4; i++)
      assert.deepEqual(await client.pair(wrong, []), {
        ok: false,
        why: 'wrong-code',
      });
    assert.deepEqual(await client.pair(wrong, []), {
      ok: false,
      why: 'locked',
    });
    assert.deepEqual(await client.pair(right, []), {
      ok: false,
      why: 'locked',
    });
  });

  it('works once for each code', async () => {
    const first = code();
    await connected();
    assert.notEqual(code(), first);
  });

  it('says so when the bridge isn’t running', async () => {
    const { client } = tab(async () => ({ ok: true, value: 1 }));
    const { port } = bridge;
    await bridge.close();
    assert.deepEqual(await client.pair('123456', []), {
      ok: false,
      why: 'not-running',
    });
    await run(port);
  });

  it('gives an app its agents back when it pairs again', async () => {
    const { client, agent } = await connected();
    client.disconnect();
    const again = tab(async () => ({ ok: true, value: 'here' }));
    const paired = await again.client.pair(code(), [agent.id]);
    assert.ok(paired.ok);
    again.client.connect(paired.token);
    await until(() => again.state() === 'connected');
    const { result } = await ask(agent.token, 'tools/call', { name: 'check' });
    assert.equal(result.content[0].text, 'here');
    assert.equal(readState(file).apps.length, 1);
  });
});

describe('who may ask', () => {
  const send = (
    p: string,
    headers: Record<string, string>,
    method = 'POST',
    body = '{}'
  ) =>
    new Promise<http.IncomingMessage>((resolve, reject) => {
      // fetch sets its own Host.
      http
        .request(url(p), { method, headers }, (res) => {
          res.resume();
          resolve(res);
        })
        .on('error', reject)
        .end(method === 'POST' ? body : undefined);
    });

  it('refuses another host, another site and an unknown token', async () => {
    const { agent } = await connected();
    const bearer = { Authorization: `Bearer ${agent.token}` };
    for (const [p, headers, status] of [
      ['/mcp', { ...bearer, Host: 'evil.example' }, 403],
      ['/mcp', { ...bearer, Origin: ORIGIN }, 403],
      ['/mcp', { Authorization: 'Bearer nope' }, 401],
      ['/mcp', {}, 401],
      ['/app', { Origin: 'https://evil.example' }, 403],
      ['/app', bearer, 403],
      // An agent's token isn't the app's.
      ['/app', { ...bearer, Origin: ORIGIN }, 401],
      ['/', {}, 404],
    ] as const)
      assert.equal((await send(p, headers)).statusCode, status, p + status);
  });

  it('lets the browser ask first, for the app’s origin only', async () => {
    const yes = await send('/app', { Origin: ORIGIN }, 'OPTIONS');
    assert.equal(yes.statusCode, 204);
    assert.equal(yes.headers['access-control-allow-origin'], ORIGIN);
    assert.equal(yes.headers['access-control-allow-private-network'], 'true');
    const no = await send(
      '/app',
      { Origin: 'https://evil.example' },
      'OPTIONS'
    );
    assert.equal(no.statusCode, 403);
  });

  it('takes only POST, and only what it knows', async () => {
    const { agent } = await connected();
    const bearer = { Authorization: `Bearer ${agent.token}` };
    assert.equal((await send('/mcp', bearer, 'GET')).statusCode, 405);
    assert.equal(
      (await send('/app', { Origin: ORIGIN }, 'GET')).statusCode,
      405
    );
    assert.equal(
      (await send('/app', { Origin: ORIGIN }, 'POST', 'nonsense')).statusCode,
      400
    );
    const { token } = await connected();
    const own = { Origin: ORIGIN, Authorization: `Bearer ${token}` };
    assert.equal(
      (await send('/app', own, 'POST', '{"do":"dance"}')).statusCode,
      400
    );
  });
});

describe('an agent’s calls', () => {
  it('reach the app with the agent’s id, and come back', async () => {
    const got: unknown[] = [];
    const { agent } = await connected(async (...call) => {
      got.push(call);
      return call[1] === 'check'
        ? { ok: true, value: { problems: 0 } }
        : { ok: false, code: 'not-allowed', message: 'Not yours.' };
    });
    const { result } = await ask(agent.token, 'tools/call', {
      name: 'check',
      arguments: { a: 1 },
    });
    assert.deepEqual(got, [[agent.id, 'check', { a: 1 }]]);
    assert.deepEqual(result, {
      content: [{ type: 'text', text: '{"problems":0}' }],
      structuredContent: { problems: 0 },
    });
    const refused = await ask(agent.token, 'tools/call', {
      name: 'apply_edit',
    });
    assert.deepEqual(refused.result, {
      content: [{ type: 'text', text: 'Not yours. (not-allowed)' }],
      isError: true,
    });
  });

  it('survive an error in the app', async () => {
    const { agent } = await connected(async () => {
      throw new Error('Broken.');
    });
    const { result } = await ask(agent.token, 'tools/call', { name: 'check' });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Broken/);
  });

  it('can overlap, and one that waits gets every call', async () => {
    const { agent } = await connected(async (_a, _n, args) => {
      const { ms } = args as { ms: number };
      await new Promise((r) => setTimeout(r, ms));
      return { ok: true, value: String(ms) };
    });
    const texts = await Promise.all(
      [120, 1, 60, 2].map(async (ms) => {
        const { result } = await ask(agent.token, 'tools/call', {
          name: 'check',
          arguments: { ms },
        });
        return result.content[0].text;
      })
    );
    assert.deepEqual(texts, ['120', '1', '60', '2']);
  });

  it('go to the tab the author used last', async () => {
    const app = await connected(async () => ({ ok: true, value: 'first' }));
    let clock = 5;
    const second = tab(
      async () => ({ ok: true, value: 'second' }),
      'other',
      () => clock
    );
    second.client.connect(app.token);
    await until(() => second.state() === 'connected');
    const who = async () =>
      (await ask(app.agent.token, 'tools/call', { name: 'check' })).result
        .content[0].text;
    assert.equal(await who(), 'second');
    clock = 0;
    second.client.touch();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(await who(), 'first');
  });

  it('say when the app is closed, or doesn’t answer', async () => {
    const { client, agent } = await connected(() => new Promise(() => {}));
    const slow = await ask(agent.token, 'tools/call', { name: 'check' });
    assert.match(slow.result.content[0].text, /didn’t answer/);
    client.disconnect();
    await new Promise((r) => setTimeout(r, 250));
    const { result } = await ask(agent.token, 'tools/call', { name: 'check' });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /isn’t open/);
    // Its tools are still listed: an agent asks once, when it starts.
    const { result: list } = await ask(agent.token, 'tools/list');
    assert.ok(list.tools.length > 5);
  });

  it('stop when the agent is removed', async () => {
    const { client, agent } = await connected();
    await client.removeAgent(agent.id);
    const res = await rpc(agent.token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    assert.equal(res.status, 401);
    assert.match(await res.text(), /Assistant setup/);
  });
});

describe('MCP', () => {
  it('opens with initialize for clients before 2026-07-28', async () => {
    const { agent } = await connected();
    const { result } = await ask(agent.token, 'initialize', {
      protocolVersion: '2025-06-18',
    });
    assert.equal(result.protocolVersion, '2025-06-18');
    assert.match(result.instructions, /propose_edit/);
    const other = await ask(agent.token, 'initialize', {
      protocolVersion: '2024-01-01',
    });
    assert.equal(other.result.protocolVersion, '2025-11-25');
    assert.deepEqual((await ask(agent.token, 'ping')).result, {});
    const note = await rpc(agent.token, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    assert.equal(note.status, 202);
    const { tools } = (await ask(agent.token, 'tools/list')).result;
    const edit = tools.find((t: { name: string }) => t.name === 'propose_edit');
    assert.equal(edit.inputSchema.type, 'object');
    assert.deepEqual(edit.annotations, {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
  });

  it('needs no opening since', async () => {
    const { agent } = await connected();
    const { result } = await (
      await modern(agent.token, 'server/discover')
    ).json();
    assert.equal(result.resultType, 'complete');
    assert.equal(result.supportedVersions[0], '2026-07-28');
    assert.equal(
      result._meta['io.modelcontextprotocol/serverInfo'].name,
      'latex-emulator'
    );
    const list = (await (await modern(agent.token, 'tools/list')).json())
      .result;
    assert.equal(list.cacheScope, 'private');
    assert.equal(typeof list.ttlMs, 'number');
    const params = { name: 'check', arguments: {} };
    for (const name of ['check', '=?base64?Y2hlY2s=?='])
      assert.equal(
        (await modern(agent.token, 'tools/call', params, { 'Mcp-Name': name }))
          .status,
        200
      );
  });

  it('refuses what doesn’t follow the protocol', async () => {
    const { agent } = await connected();
    const { token } = agent;
    const refused = async (
      res: Promise<Response>,
      status: number,
      code: number
    ) => {
      const r = await res;
      const { error } = await r.json();
      assert.deepEqual([r.status, error.code], [status, code]);
      return error;
    };
    const call = { name: 'check' };
    await refused(rpc(token, '{'), 400, -32700);
    await refused(rpc(token, [1]), 400, -32600);
    await refused(
      rpc(token, { jsonrpc: '2.0', id: null, method: 'ping' }),
      400,
      -32600
    );
    await refused(
      modern(token, 'tools/call', call, { 'Mcp-Name': 'other' }),
      400,
      -32020
    );
    await refused(
      modern(token, 'tools/list', {}, { 'Mcp-Method': 'ping' }),
      400,
      -32020
    );
    await refused(modern(token, 'ping'), 404, -32601);
    await refused(modern(token, 'tools/call', { name: 'nope' }), 400, -32602);
    await refused(
      rpc(
        token,
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {
            _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
          },
        },
        { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' }
      ),
      400,
      -32602
    );
    const old = await refused(
      rpc(
        token,
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { 'MCP-Protocol-Version': '1999-01-01' }
      ),
      400,
      -32022
    );
    assert.equal(old.data.requested, '1999-01-01');
    await refused(
      rpc(token, { jsonrpc: '2.0', id: 1, method: 'resources/list' }),
      200,
      -32601
    );
  });
});

describe('restarts', () => {
  it('keep the connection and the agents', async () => {
    const { agent, state } = await connected(async () => ({
      ok: true,
      value: 'still here',
    }));
    const { port } = bridge;
    await bridge.close();
    await until(() => state() === 'waiting');
    await run(port);
    await until(() => state() === 'connected');
    const { result } = await ask(agent.token, 'tools/call', { name: 'check' });
    assert.equal(result.content[0].text, 'still here');
  });

  it('tell an app the bridge no longer knows', async () => {
    const { state } = await connected();
    const { port } = bridge;
    await bridge.close();
    fs.rmSync(file);
    await run(port);
    await until(() => state() === 'forgotten');
  });

  it('refuse a broken file rather than lose the agents', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{');
    assert.throws(() => readState(file), /delete it to start over/);
  });
});

describe('the keychain (ADR 0066)', () => {
  const keys = new Map<string, string>();
  const restart = async (k: Keychain | null) => {
    await bridge.close();
    keychain = k;
    await run();
  };
  afterEach(() => {
    keychain = null;
    keys.clear();
  });

  it('gives a paired app the key of its own site', async () => {
    let made = 0;
    await restart({
      async key(origin, create) {
        const there = keys.get(origin);
        // Slow, as a keychain is: two at once must not make two keys.
        await new Promise((r) => setTimeout(r, 5));
        if (!there && create) keys.set(origin, `key-${++made}`);
        return there ?? keys.get(origin) ?? null;
      },
    });
    const { client, statuses } = await connected();
    assert.deepEqual(
      statuses.filter((s) => s.state === 'connected').map((s) => s.keychain),
      [true]
    );
    assert.equal(await client.keychainKey(false), null);
    assert.deepEqual(
      await Promise.all([client.keychainKey(true), client.keychainKey(true)]),
      ['key-1', 'key-1']
    );
    assert.deepEqual([...keys.keys()], [ORIGIN]);
  });

  it('says why it can’t, and nothing to a page that isn’t paired', async () => {
    await restart({
      key: async () => {
        throw new Error('The keychain is locked.');
      },
    });
    await assert.rejects(
      tab(async () => ({ ok: true, value: {} })).client.keychainKey(true),
      /isn’t connected/
    );
    const res = await fetch(url('/app'), {
      method: 'POST',
      headers: { Origin: ORIGIN, Authorization: 'Bearer guess' },
      body: JSON.stringify({ do: 'keychain-key', create: true }),
    });
    assert.equal(res.status, 401);
    const { client } = await connected();
    await assert.rejects(client.keychainKey(true), /is locked/);
    await restart(null);
  });

  it('a computer without one says so', async () => {
    const { client, statuses } = await connected();
    assert.ok(statuses.some((s) => s.state === 'connected' && !s.keychain));
    await assert.rejects(client.keychainKey(true), /no keychain/);
  });
});
