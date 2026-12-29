/**
 * The plugin in a real Zotero (ADR 0024 §7): build the .xpi, install it
 * into a throwaway profile with its own data directory, start Zotero
 * headless, and drive the MCP endpoint over HTTP.
 *
 *   ZOTERO_DIR=/path/to/Zotero_linux-x86_64 npm run test:zotero
 *
 * Needs Xvfb (xvfb-run) on Linux, and nothing else on port 23119: quit
 * your own Zotero first. Your library is never touched: the profile and
 * data directory are created in a temporary folder and deleted after.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SEED_ID, SEED_PATH, pdf, seedXpi } from './seed.ts';
import {
  ADD_ITEM_METHOD,
  REJECT_ZETTEL_METHOD,
  ZETTELS_METHOD,
  DECIDE_METHOD,
  LIBRARY_METHOD,
  MATERIAL_METHOD,
  MCP_PATH,
  SUGGESTIONS_METHOD,
  TOKEN_META_KEY,
  ZOTERO_PORT,
} from '../src/protocol.ts';

const ZOTERO_DIR = process.env.ZOTERO_DIR;
const root = path.resolve(import.meta.dirname, '../..');
const meta = JSON.parse(
  fs.readFileSync(path.join(root, 'zotero-plugin/plugin.json'), 'utf8')
);
const APP = new URL(meta.site).origin;
const AGENT_TOKEN = 'integration-agent-token-0123456789abcdef';
const APP_TOKEN = 'integration-app-token-0123456789abcdefgh';
const WRITER_TOKEN = 'integration-writer-token-0123456789abcd';

let zotero: ChildProcess | undefined;
let tmp = '';
let log = '';
const STUCK_MS = 30_000;
const LOG_TAIL = 8000;

interface Reply {
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** node:http, so tests can set Host and Origin as a browser or attacker would. */
function request(
  pathname: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {}
) {
  return new Promise<Reply>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: ZOTERO_PORT,
        path: pathname,
        method: init.method ?? 'POST',
        headers: {
          host: `127.0.0.1:${ZOTERO_PORT}`,
          // Zotero's server refuses a POST without a length (no chunking).
          ...(init.body
            ? { 'content-length': String(Buffer.byteLength(init.body)) }
            : {}),
          ...init.headers,
        },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: res.headers,
            body,
          })
        );
      }
    );
    req.on('error', reject);
    // A stuck Zotero must fail the test, not hold the job for hours.
    req.setTimeout(STUCK_MS, () =>
      req.destroy(
        new Error(
          `No answer from Zotero in ${STUCK_MS / 1000} s to ${pathname} ${init.body ?? ''}\n--- Zotero log (tail) ---\n${log.slice(-LOG_TAIL)}`
        )
      )
    );
    if (init.body) req.write(init.body);
    req.end();
  });
}

let nextId = 1;
const rpcBody = (method: string, params?: Record<string, unknown>) =>
  JSON.stringify({
    jsonrpc: '2.0',
    id: nextId++,
    method,
    ...(params ? { params } : {}),
  });

/** An outside agent: standard MCP with a bearer token. */
const agent = (method: string, params?: Record<string, unknown>) =>
  request(MCP_PATH, {
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: rpcBody(method, params),
  });

const callTool = async (
  name: string,
  args: Record<string, unknown>,
  token = AGENT_TOKEN
) => {
  const res = await request(MCP_PATH, {
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: rpcBody('tools/call', { name, arguments: args }),
  });
  assert.strictEqual(res.status, 200, res.body);
  const body = JSON.parse(res.body);
  return body.result ?? body;
};
const write = (name: string, args: Record<string, unknown>) =>
  callTool(name, args, WRITER_TOKEN);

async function waitFor(
  what: string,
  check: () => Promise<boolean>,
  seconds = 90
) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    `Timed out waiting for ${what}.\n--- Zotero log (tail) ---\n${log.slice(-LOG_TAIL)}`
  );
}

before(async () => {
  assert.ok(ZOTERO_DIR, 'Set ZOTERO_DIR to an unpacked Zotero for Linux.');
  const busy = await request('/connector/ping', { method: 'GET' }).then(
    () => true,
    () => false
  );
  assert.ok(
    !busy,
    `Something already answers on port ${ZOTERO_PORT}: quit Zotero first.`
  );

  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zotero-it-'));
  execFileSync(
    process.execPath,
    [path.join(root, 'scripts/build-zotero-plugin.ts'), tmp],
    { stdio: 'inherit' }
  );
  const profile = path.join(tmp, 'profile');
  const data = path.join(tmp, 'data');
  fs.mkdirSync(path.join(profile, 'extensions'), { recursive: true });
  fs.mkdirSync(data);
  // Sideloaded: Firefox installs an .xpi named after the add-on's ID.
  fs.copyFileSync(
    path.join(tmp, 'zotero/latex-emulator-zotero.xpi'),
    path.join(profile, 'extensions', `${meta.id}.xpi`)
  );
  fs.writeFileSync(
    path.join(profile, 'extensions', `${SEED_ID}.xpi`),
    await seedXpi(meta.zotero)
  );
  const clients = [
    {
      id: 'agent',
      name: 'Integration agent',
      origin: null,
      token: AGENT_TOKEN,
      scopes: ['read'],
      createdAt: 1,
    },
    {
      id: 'writer',
      name: 'Integration writer',
      origin: null,
      token: WRITER_TOKEN,
      scopes: ['read', 'write-notes', 'suggest', 'write-items'],
      createdAt: 3,
    },
    {
      id: 'app',
      name: 'LaTeX Emulator',
      origin: APP,
      token: APP_TOKEN,
      scopes: ['read', 'write-notes', 'suggest', 'write-items'],
      createdAt: 2,
    },
  ];
  const prefs: Record<string, string | number | boolean> = {
    'extensions.autoDisableScopes': 0,
    'extensions.enabledScopes': 15,
    'extensions.update.enabled': false,
    'app.update.enabled': false,
    'extensions.zotero.dataDir': data,
    'extensions.zotero.useDataDir': true,
    'extensions.zotero.firstRunGuidance': false,
    'extensions.zotero.sync.autoSync': false,
    'extensions.zotero.automaticScraperUpdates': false,
    'extensions.latex-emulator.clients': JSON.stringify(clients),
  };
  fs.writeFileSync(
    path.join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
      .join('\n') + '\n'
  );

  const command = [
    path.join(ZOTERO_DIR!, 'zotero'),
    '-profile',
    profile,
    '-ZoteroDebugText',
  ];
  zotero = process.env.DISPLAY
    ? spawn(command[0], command.slice(1), { stdio: 'pipe' })
    : spawn('xvfb-run', ['-a', ...command], { stdio: 'pipe', detached: true });
  zotero.stdout?.on('data', (c) => (log += c));
  zotero.stderr?.on('data', (c) => (log += c));

  await waitFor(
    'Zotero',
    async () =>
      (await request('/connector/ping', { method: 'GET' })).status === 200
  );
  await waitFor('the plugin', async () => (await agent('ping')).status === 200);
  // Zotero's own connector endpoint adds an item, as a browser extension would.
  await waitFor('the library', async () => {
    const res = await request('/connector/saveItems', {
      headers: {
        'content-type': 'application/json',
        'x-zotero-connector-api-version': '3',
      },
      body: JSON.stringify({
        sessionID: `it-${Date.now()}`,
        uri: 'https://example.org/odum',
        items: [
          {
            itemType: 'book',
            title:
              'Environmental Accounting: Emergy and Environmental Decision Making',
            creators: [
              {
                firstName: 'Howard T.',
                lastName: 'Odum',
                creatorType: 'author',
              },
            ],
            date: '1996',
            publisher: 'Wiley',
            tags: ['emergy'],
          },
        ],
      }),
    });
    return res.status === 201;
  });
});

after(() => {
  if (zotero?.pid) {
    try {
      // xvfb-run starts Zotero in its own process group: stop them all.
      process.kill(
        zotero.pid > 0 && !process.env.DISPLAY ? -zotero.pid : zotero.pid,
        'SIGTERM'
      );
    } catch {
      /* already gone */
    }
  }
  // ZOTERO_LOG=<file> keeps Zotero's debug output (CI uploads it).
  if (process.env.ZOTERO_LOG) fs.writeFileSync(process.env.ZOTERO_LOG, log);
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

test('initialize: the plugin answers as an MCP server, naming this Zotero', async () => {
  const res = await agent('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
  });
  assert.strictEqual(res.status, 200, res.body);
  const { result } = JSON.parse(res.body);
  assert.strictEqual(result.serverInfo.name, 'latex-emulator-zotero');
  assert.strictEqual(result.serverInfo.version, meta.version);
  assert.match(result.instructions, /Zotero \d+\.\d+/);
});

test('tools/list: a read-only token gets the read tools only', async () => {
  const res = await agent('tools/list');
  const names = JSON.parse(res.body).result.tools.map(
    (t: { name: string }) => t.name
  );
  assert.deepStrictEqual(names, [
    'search_items',
    'get_item',
    'get_annotations',
    'get_fulltext',
    'zettel_list',
    'zettel_get',
    'zettel_search',
    'collections_list',
  ]);
});

test('the Zettelkasten in a real Zotero: create, branch, link, read, retitle, accept', async () => {
  // No collection yet: an empty Zettelkasten, not an error.
  const empty = await callTool('zettel_list', {});
  assert.deepStrictEqual(empty.structuredContent, { zettels: [] });
  // A read-only token can't write.
  const refused = await callTool('zettel_create', { title: 'x' });
  assert.match(refused.error.message, /may not use zettel_create/);

  const odum = (await callTool('search_items', { query: 'odum' }))
    .structuredContent.items[0].key;
  const first = await write('zettel_create', {
    title: 'Energy is the currency of systems',
    body: 'Odum’s claim, in my words.\n\nSecond paragraph.',
    sources: [odum],
  });
  assert.strictEqual(first.isError, undefined, JSON.stringify(first));
  assert.strictEqual(first.structuredContent.zettel.id, '1');
  const child = await write('zettel_create', {
    title: 'Emergy counts the energy it took',
    under: '1',
    links: ['1'],
  });
  assert.strictEqual(child.structuredContent.zettel.id, '1a');

  const got = (await callTool('zettel_get', { id: '1' })).structuredContent
    .zettel;
  assert.strictEqual(got.title, 'Energy is the currency of systems');
  assert.strictEqual(
    got.body,
    'Odum’s claim, in my words.\n\nSecond paragraph.'
  );
  assert.deepStrictEqual(got.tags, ['zk/inbox']);
  assert.deepStrictEqual(got.sources, [
    {
      key: odum,
      title:
        'Environmental Accounting: Emergy and Environmental Decision Making',
      citationKey: 'odum_environmental_1996',
    },
  ]);
  // Related works both ways: 1a linked to 1, so 1 shows 1a.
  assert.deepStrictEqual(got.links, [
    { id: '1a', title: 'Emergy counts the energy it took' },
  ]);
  assert.deepStrictEqual(got.children, [
    { id: '1a', title: 'Emergy counts the energy it took' },
  ]);

  const listed = (await callTool('zettel_list', {})).structuredContent.zettels;
  assert.deepStrictEqual(
    listed.map((z: { id: string }) => z.id),
    ['1', '1a']
  );
  const found = (await callTool('zettel_search', { query: 'my words' }))
    .structuredContent.zettels;
  assert.deepStrictEqual(
    found.map((z: { id: string }) => z.id),
    ['1']
  );

  await write('zettel_update', { id: '1a', title: 'Emergy is energy memory' });
  await write('zettel_tag', { id: '1', remove: ['zk/inbox'], add: ['energy'] });
  await write('zettel_unlink', { id: '1a', zettel: '1' });
  const after = (await callTool('zettel_get', { id: '1' })).structuredContent
    .zettel;
  assert.deepStrictEqual(after.tags, ['energy']);
  assert.deepStrictEqual(after.links, []);
  assert.deepStrictEqual(after.children, [
    { id: '1a', title: 'Emergy is energy memory' },
  ]);
});

test('search_items and get_item read the real library', async () => {
  const search = await callTool('search_items', { query: 'odum' });
  assert.strictEqual(search.isError, undefined, JSON.stringify(search));
  const [hit] = search.structuredContent.items;
  assert.strictEqual(
    hit.title,
    'Environmental Accounting: Emergy and Environmental Decision Making'
  );
  assert.deepStrictEqual(hit.creators, ['Odum, Howard T.']);
  assert.strictEqual(hit.year, '1996');
  assert.strictEqual(hit.citationKey, 'odum_environmental_1996');
  assert.match(hit.uri, /^zotero:\/\/select\/library\/items\/[A-Z0-9]{8}$/);

  const got = await callTool('get_item', { key: hit.key });
  assert.strictEqual(got.structuredContent.item.fields.publisher, 'Wiley');
  assert.deepStrictEqual(got.structuredContent.item.tags, ['emergy']);
  assert.match(got.structuredContent.item.bibtex, /@book\{/);

  const none = await callTool('get_item', { key: 'ZZZZ9999' });
  assert.strictEqual(none.isError, true);
});

test('get_annotations and get_fulltext read a real PDF', async () => {
  const { key } = (await callTool('search_items', { query: 'odum' }))
    .structuredContent.items[0];
  // Nothing attached yet: no marks, and no text to read.
  const none = await callTool('get_annotations', { key });
  assert.deepStrictEqual(none.structuredContent, {
    annotations: [],
    more: false,
  });
  assert.strictEqual((await callTool('get_fulltext', { key })).isError, true);

  const file = path.join(tmp, 'odum.pdf');
  fs.writeFileSync(
    file,
    pdf([
      'Energy is the currency of all systems.',
      'Emergy is the available energy used up to make something.',
    ])
  );
  const seeded = await request(SEED_PATH, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      parent: key,
      path: file,
      highlight: {
        text: 'Emergy is the available energy',
        comment: 'His definition.',
        pageLabel: '2',
      },
    }),
  });
  assert.strictEqual(seeded.status, 200, seeded.body);
  const attachment = seeded.body;

  const marked = await callTool('get_annotations', { key });
  const [mark] = marked.structuredContent.annotations;
  assert.deepStrictEqual(
    { ...mark, key: '' },
    {
      key: '',
      attachment,
      type: 'highlight',
      text: 'Emergy is the available energy',
      comment: 'His definition.',
      pageLabel: '2',
      tags: ['definition'],
    }
  );

  const whole = (await callTool('get_fulltext', { key })).structuredContent;
  assert.strictEqual(whole.attachment.key, attachment);
  assert.match(whole.parts[0].text, /currency of all systems/);
  assert.match(whole.parts[0].text, /used up to make something/);
  const found = (await callTool('get_fulltext', { key, query: 'emergy' }))
    .structuredContent;
  assert.strictEqual(found.parts.length, 1, JSON.stringify(whole));
  assert.match(found.parts[0].text, /Emergy is the available energy/);
  // Zotero separates pages with form feeds, so a passage has its page.
  assert.strictEqual(found.parts[0].page, 2, JSON.stringify(whole));
});

/** One of the app's own methods, as a click there sends it. */
const click = async (method: string, params: Record<string, unknown> = {}) => {
  const res = await request(MCP_PATH, {
    headers: { 'content-type': 'text/plain', origin: APP },
    body: rpcBody(method, {
      ...params,
      _meta: { [TOKEN_META_KEY]: APP_TOKEN },
    }),
  });
  assert.strictEqual(res.status, 200, res.body);
  const { result } = JSON.parse(res.body);
  assert.ok(result && !result.isError, res.body);
  return result.structuredContent;
};

test('agents tidy a real library, and the user decides', async () => {
  // The user adds two copies of one work from the app, in a new collection.
  const csl = {
    type: 'article-journal',
    title: 'Energy, ecology, and economics',
    author: [{ family: 'Odum', given: 'Howard T.' }],
    issued: { 'date-parts': [[1973]] },
    'container-title': 'Ambio',
  };
  const first = await click(ADD_ITEM_METHOD, {
    csl: { ...csl, DOI: '10.1234/ambio.1973' },
    tags: ['radar'],
    collection: 'To read',
  });
  assert.strictEqual(first.existed, false);
  assert.deepStrictEqual(
    await click(ADD_ITEM_METHOD, {
      csl: { ...csl, DOI: 'https://doi.org/10.1234/AMBIO.1973' },
    }),
    { key: first.key, existed: true }
  );
  const copy = await click(ADD_ITEM_METHOD, { csl });
  assert.strictEqual(copy.existed, false);
  const item = async (key: string) =>
    (await callTool('get_item', { key })).structuredContent.item;
  const added = await item(first.key);
  assert.strictEqual(added.itemType, 'journalArticle');
  assert.strictEqual(added.fields.publicationTitle, 'Ambio');
  assert.deepStrictEqual(added.creators, ['Odum, Howard T.']);
  assert.deepStrictEqual(added.tags, ['radar']);

  const tool = async (name: string, args: Record<string, unknown>) => {
    const r = await write(name, args);
    assert.ok(!r.isError && r.structuredContent, JSON.stringify(r));
    return r.structuredContent;
  };
  // An identifier it has already: no lookup, so no network.
  const again = await tool('item_add', { identifier: '10.1234/ambio.1973' });
  assert.strictEqual(again.existed, true);
  assert.strictEqual(again.item.key, first.key);

  await tool('item_tag', { keys: [copy.key], tags: ['energy'] });
  const { collection } = await tool('collection_add', {
    collection: 'To read',
    keys: [copy.key],
  });
  const { collections } = (await callTool('collections_list', {}))
    .structuredContent;
  assert.deepStrictEqual(
    collections.filter((c: { name: string }) => c.name === 'To read'),
    [{ key: collection, name: 'To read', parent: null }]
  );
  const note = await tool('note_add', { key: copy.key, text: 'Read this.' });
  assert.match(note.note, /^[A-Z0-9]{8}$/);

  // A reply to the highlight the seeded PDF has.
  const odum = (await callTool('search_items', { query: 'accounting' }))
    .structuredContent.items[0].key;
  const [mark] = (await callTool('get_annotations', { key: odum }))
    .structuredContent.annotations;
  const reply = await tool('note_add', {
    annotation: mark.key,
    text: 'Compare his 1973 paper.',
  });
  assert.strictEqual(reply.item, odum);

  // Suggestions wait for the user.
  const wrong = await write('suggest_fix', {
    key: first.key,
    changes: [{ field: 'ISBN', value: '1' }],
    reason: 'x',
  });
  assert.match(wrong.content[0].text, /has no field ISBN/);
  await tool('suggest_fix', {
    key: first.key,
    changes: [{ field: 'volume', value: '2' }],
    reason: 'The journal’s site.',
  });
  await tool('suggest_merge', {
    keep: first.key,
    duplicates: [copy.key],
    reason: 'The same paper.',
  });
  assert.strictEqual((await item(first.key)).fields.volume, undefined);
  const { suggestions } = await click(SUGGESTIONS_METHOD);
  assert.deepStrictEqual(
    suggestions.map((s: { kind: string; by: string }) => [s.kind, s.by]),
    [
      ['fix', 'Integration writer'],
      ['merge', 'Integration writer'],
    ]
  );
  for (const { id } of suggestions)
    await click(DECIDE_METHOD, { id, accept: true });
  const merged = await item(first.key);
  assert.strictEqual(merged.fields.volume, '2');
  assert.deepStrictEqual(merged.tags.sort(), ['energy', 'radar']);
  const left = (await callTool('search_items', { query: 'ecology' }))
    .structuredContent.items;
  assert.deepStrictEqual(
    left.map((i: { key: string }) => i.key),
    [first.key]
  );
});

test('the Zettels view: everything at once, and rejecting from the inbox', async () => {
  const made = await write('zettel_create', { title: 'An agent’s idea' });
  const { key, id } = made.structuredContent.zettel;
  const before = (await click(ZETTELS_METHOD)).zettels;
  const root = before.find((z: { id: string }) => z.id === '1');
  assert.strictEqual(
    root.body,
    'Odum’s claim, in my words.\n\nSecond paragraph.'
  );
  assert.strictEqual(root.sources[0].citationKey, 'odum_environmental_1996');
  await click(REJECT_ZETTEL_METHOD, { key });
  const after = (await click(ZETTELS_METHOD)).zettels;
  assert.deepStrictEqual(
    after.map((z: { id: string }) => z.id),
    before.map((z: { id: string }) => z.id).filter((x: string) => x !== id)
  );
});

test('what zettels are drafted from: the works, and what is held on each', async () => {
  const { items } = await click(LIBRARY_METHOD);
  const odum = items.find((i: { title: string }) =>
    i.title.startsWith('Environmental Accounting')
  );
  assert.ok(odum, JSON.stringify(items));
  const added = await write('note_add', { key: odum.key, text: 'An agent’s.' });
  assert.ok(!added.isError, JSON.stringify(added));
  const m = await click(MATERIAL_METHOD, { key: odum.key });
  assert.strictEqual(m.year, '1996');
  assert.strictEqual(m.annotations[0].text, 'Emergy is the available energy');
  assert.deepStrictEqual(m.notes, []);
});

test('the app’s simple request works, with CORS for its origin only', async () => {
  const res = await request(MCP_PATH, {
    headers: {
      'content-type': 'text/plain;charset=UTF-8',
      origin: APP,
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140',
    },
    body: rpcBody('tools/call', {
      name: 'search_items',
      arguments: { query: 'emergy' },
      _meta: { [TOKEN_META_KEY]: APP_TOKEN },
    }),
  });
  assert.strictEqual(res.status, 200, res.body);
  assert.strictEqual(res.headers['access-control-allow-origin'], APP);
  assert.strictEqual(
    JSON.parse(res.body).result.structuredContent.items.length,
    1
  );
});

test('refused: another website, a missing token, another Host', async () => {
  const evil = await request(MCP_PATH, {
    headers: {
      'content-type': 'text/plain',
      origin: 'https://evil.example',
      'user-agent': 'Mozilla/5.0',
    },
    body: rpcBody('ping', { _meta: { [TOKEN_META_KEY]: APP_TOKEN } }),
  });
  assert.strictEqual(evil.status, 403);
  assert.strictEqual(evil.headers['access-control-allow-origin'], undefined);

  const anonymous = await request(MCP_PATH, {
    headers: { 'content-type': 'application/json' },
    body: rpcBody('ping'),
  });
  assert.strictEqual(anonymous.status, 401);
  assert.strictEqual(anonymous.statusText, 'Unauthorized');

  const rebound = await request(MCP_PATH, {
    headers: {
      host: `attacker.example:${ZOTERO_PORT}`,
      'content-type': 'application/json',
      authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: rpcBody('ping'),
  });
  // Zotero's own server refuses it first, with a 400 (its wording varies
  // by version), before any endpoint runs; our 403 is the second layer
  // (server.test.ts).
  assert.strictEqual(rebound.status, 400);
});

test('GET is 405 (no SSE stream), with the right status text', async () => {
  const res = await request(MCP_PATH, {
    method: 'GET',
    headers: { authorization: `Bearer ${AGENT_TOKEN}` },
  });
  assert.strictEqual(res.status, 405);
  assert.strictEqual(res.statusText, 'Method Not Allowed');
});
