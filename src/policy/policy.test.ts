import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  LOCKED,
  SERVICES,
  allowedOrigins,
  isAllowed,
  parsePolicy,
  privacyStatement,
} from './policy.ts';
import type { Policy } from './policy.ts';
import { applyPolicy, connectSources, readPolicyBlock } from './html.ts';
import { AZURE_ORIGINS, PROVIDERS } from '../assistant/providers.ts';
import { RELAYS } from '../sync/relay-address.ts';

const index = fs.readFileSync(
  new URL('../../index.html', import.meta.url),
  'utf8'
);

function policy(json: object): Policy {
  const r = parsePolicy(json);
  assert.ok(r.ok, r.ok ? '' : r.problems.join('\n'));
  return r.policy;
}
function problems(json: unknown): string {
  const r = parsePolicy(json);
  assert.ok(!r.ok);
  return r.problems.join('\n');
}

test('what a policy leaves out is off', () => {
  assert.deepStrictEqual(policy({ organisation: 'Example Institute' }), {
    ...LOCKED,
    organisation: 'Example Institute',
  });
  assert.deepStrictEqual(allowedOrigins(LOCKED), []);
});

test('a full policy is read', () => {
  const p = policy({
    organisation: 'Example Institute',
    contact: 'it@example.org',
    site: 'https://latex.example.org/app/',
    storage: 'memory',
    services: ['doi', 'zotero-app'],
    assistant: {
      providers: ['local'],
      localServers: ['https://llm.example.org/v1/', 'http://localhost:8080/v1'],
    },
    library: {
      resolver: 'https://resolver.example.org/',
      proxy: 'https://proxy.example.org/login?url=',
    },
    styles: [{ name: 'House', sentenceWords: 30 }],
    defaultStyle: 'House',
    licence: { holder: 'Example Institute', reference: 'EX-1' },
    extensions: true,
  });
  assert.strictEqual(p.extensions, true);
  assert.strictEqual(p.storage, 'memory');
  // Tidied, so it can be compared and joined with a path.
  assert.deepStrictEqual(p.assistant.localServers, [
    'https://llm.example.org/v1',
    'http://localhost:8080/v1',
  ]);
  assert.strictEqual(p.styles[0].sentenceWords, 30);
  assert.deepStrictEqual(p.licence, {
    holder: 'Example Institute',
    reference: 'EX-1',
    expires: '',
  });
  const origins = allowedOrigins(p);
  assert.ok(origins.includes('https://doi.org'));
  assert.ok(origins.includes('http://127.0.0.1:23119'));
  assert.ok(origins.includes('https://llm.example.org'));
  assert.ok(!origins.includes('https://api.anthropic.com'));
  assert.strictEqual(new Set(origins).size, origins.length);
});

test('mistakes are named, all of them at once', () => {
  assert.match(problems('no'), /JSON object/);
  assert.match(problems({}), /organisation/);
  const all = problems({
    organisation: 'X',
    storage: 'cloud',
    services: ['doi', 'dio'],
    provders: [],
    assistant: {
      providers: ['openai'],
      localServers: ['ftp://a', 'not an address', 'https://u:p@a.example'],
      model: 'x',
    },
    library: { resolver: 'javascript:alert(1)' },
    styles: [{}],
    defaultStyle: 'None',
    licence: { holder: 3 },
    extensions: 'yes',
    contact: 5,
    site: 'https://a.example/app',
  });
  for (const part of [
    /storage/,
    /“dio”/,
    /provders/,
    /“openai”/,
    /ftp:\/\/a/,
    /not an address/,
    /u:p@a\.example/,
    /assistant\.model/,
    /library\.resolver/,
    /styles\[0\]/,
    /defaultStyle/,
    /licence\.holder/,
    /extensions must be true or false/,
    /contact/,
    /site must end/,
  ])
    assert.match(all, part);
  assert.match(problems({ organisation: 'X', services: 'doi' }), /list/);
  assert.match(problems({ organisation: 'X', assistant: [] }), /assistant/);
  // Servers without the provider that uses them do nothing: say so.
  assert.match(
    problems({
      organisation: 'X',
      assistant: { localServers: ['http://localhost:8080/v1'] },
    }),
    /add “local”/
  );
});

test('the local provider with no servers listed means this computer', () => {
  const p = policy({ organisation: 'X', assistant: { providers: ['local'] } });
  const allowed = allowedOrigins(p);
  assert.ok(isAllowed('http://localhost:8080/v1/models', allowed));
  assert.ok(isAllowed('http://127.0.0.1:9999/', allowed));
  assert.ok(!isAllowed('http://localhost.example.org/', allowed));
  assert.ok(!isAllowed('https://llm.example.org/v1', allowed));
});

test('Azure OpenAI: the resources a policy names, or any', () => {
  const azure = (azureResources?: string[]) =>
    allowedOrigins(
      policy({
        organisation: 'X',
        assistant: { providers: ['azure'], azureResources },
      })
    );
  assert.deepStrictEqual(azure(['https://uni.openai.azure.com/']), [
    'https://uni.openai.azure.com',
  ]);
  const any = azure();
  assert.deepStrictEqual(any, [...AZURE_ORIGINS]);
  assert.ok(isAllowed('https://uni.openai.azure.com/openai/v1/x', any));
  assert.ok(!isAllowed('http://uni.openai.azure.com/', any));
  assert.ok(!isAllowed('https://openai.azure.com/', any));
  assert.ok(!isAllowed('https://uni.openai.azure.com.evil.example/', any));
  assert.ok(!isAllowed('https://evilopenai.azure.com/', any));
  assert.match(
    problems({
      organisation: 'X',
      assistant: { azureResources: ['http://uni.openai.azure.com'] },
    }),
    /isn’t an https/
  );
  assert.match(
    problems({
      organisation: 'X',
      assistant: { azureResources: ['https://uni.openai.azure.com'] },
    }),
    /add “azure”/
  );
});

test('origins are matched whole', () => {
  const allowed = ['https://doi.org'];
  assert.ok(isAllowed('https://doi.org/10.1/x', allowed));
  assert.ok(!isAllowed('https://doi.org.example.com/', allowed));
  assert.ok(!isAllowed('http://doi.org/', allowed));
  assert.ok(!isAllowed('https://doi.org:8443/', allowed));
  assert.ok(!isAllowed('nonsense', allowed));
});

test('every host the published app may reach belongs to a service or provider', () => {
  const known = new Set([
    "'self'",
    // Vite's development server. Never ws: alone, which is any host.
    'ws://localhost:*',
    'ws://127.0.0.1:*',
    // Any port on this computer: local model servers, Zotero, the bridge.
    'http://localhost:*',
    'http://127.0.0.1:*',
    ...Object.values(SERVICES).flatMap((s) => s.origins),
    ...AZURE_ORIGINS,
    // Pairing (ADR 0103). Not a service, because a private copy can't have
    // it: paired devices connect to each other, which no list of hosts covers.
    ...Object.values(RELAYS),
    ...Object.values(PROVIDERS)
      .filter((p) => p.baseUrl)
      .map((p) => new URL(p.baseUrl).origin),
  ]);
  const sources = connectSources(index);
  assert.ok(sources.length > 10);
  assert.deepStrictEqual(
    sources.filter((s) => !known.has(s)),
    [],
    'give the new host to a service in src/policy/policy.ts'
  );
});

test('a private page has the policy, and a CSP with only its hosts', () => {
  const p = policy({
    organisation: 'A </script><b> & Co',
    services: ['doi'],
    assistant: {
      providers: ['local'],
      localServers: ['http://10.0.0.5:8080/v1'],
    },
  });
  const html = applyPolicy(index, p);
  const sources = connectSources(html);
  assert.deepStrictEqual(sources, ["'self'", ...allowedOrigins(p)]);
  assert.match(html, /form-action 'none'/);
  assert.ok(!html.includes('</script><b>'));
  const block =
    /<script type="application\/json" id="latex-emulator-policy">([^]*?)<\/script>/.exec(
      html
    );
  assert.ok(block);
  const read = readPolicyBlock(block[1]);
  assert.deepStrictEqual(read, p);
  // Before anything that could run.
  assert.ok(block.index < html.indexOf('type="module"'));
  // Applying another replaces the first.
  const again = applyPolicy(html, LOCKED);
  assert.strictEqual(again.match(/id="latex-emulator-policy"/g)!.length, 1);
  assert.deepStrictEqual(connectSources(again), ["'self'"]);
  assert.throws(
    () => applyPolicy('<html></html>', p),
    /Content-Security-Policy/
  );
});

test('a page whose policy can’t be read allows nothing', () => {
  for (const text of ['', '{', '{"organisation":""}', 'null'])
    assert.deepStrictEqual(readPolicyBlock(text), LOCKED);
});

test('the statement says what is true, and no more', () => {
  const say = (json: object, ramOnly = false) =>
    privacyStatement(
      policy({ organisation: 'Example Institute', ...json }),
      ramOnly
    );
  assert.strictEqual(say({}).headline, 'Nothing leaves this device');
  assert.strictEqual(
    say({ assistant: { providers: ['local'] }, services: ['zotero-app'] })
      .headline,
    'Nothing leaves this device'
  );
  // An agent on this computer can pass on what it reads.
  assert.strictEqual(
    say({ services: ['agents'] }).headline,
    'Nothing leaves this device, except through agents you connect'
  );
  const lan = say({
    assistant: {
      providers: ['local'],
      localServers: ['https://llm.example.org/v1', 'http://localhost:8080/v1'],
    },
  });
  assert.strictEqual(lan.headline, 'Connects only to llm.example.org');
  const many = say({ services: ['doi', 'papers'] });
  assert.match(many.headline, /^Connects only to \d+ sites$/);
  assert.ok(many.hosts.includes('doi.org'));
  assert.strictEqual(many.ram, '');
  assert.match(say({}, true).ram, /memory/);
  // Without a policy the app may use every service: only the memory counts.
  const open = privacyStatement(null, true);
  assert.strictEqual(open.headline, '');
  assert.match(open.ram, /memory/);
});

test('the example in the documentation is a policy', () => {
  const file = new URL('../../docs/policy-example.json', import.meta.url);
  policy(JSON.parse(fs.readFileSync(file, 'utf8')));
});
