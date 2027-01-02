import assert from 'node:assert';
import fs from 'node:fs';
import { test } from 'node:test';
import { RELAYS, relayFor } from './relay-address.ts';

const SITE = 'https://sholtomaud.github.io';
const read = (path: string) =>
  fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('a site has the relay that answers it, and another site none', () => {
  assert.match(relayFor(SITE, ''), /^wss:\/\//);
  assert.strictEqual(relayFor('https://example.org', ''), '');
  assert.strictEqual(relayFor('http://localhost:5173', ''), '');
});

test('only a relay on this computer can be tried instead', () => {
  const local = 'ws://localhost:8787';
  assert.strictEqual(relayFor('http://localhost:5173', local), local);
  assert.strictEqual(relayFor(SITE, 'wss://evil.example'), RELAYS[SITE]);
  assert.strictEqual(
    relayFor('https://example.org', 'ws://localhost.evil.example'),
    ''
  );
});

test('the relay answers each site, and the page may reach it', () => {
  const { vars } = JSON.parse(read('relay/wrangler.json')) as {
    vars: { ORIGINS: string };
  };
  assert.deepStrictEqual(vars.ORIGINS.split(' '), Object.keys(RELAYS));
  const connect = /connect-src ([^;]*);/.exec(read('index.html'))![1];
  for (const relay of Object.values(RELAYS))
    assert.ok(connect.split(' ').includes(relay), relay);
});
