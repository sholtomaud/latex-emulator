import test from 'node:test';
import assert from 'node:assert';
import { NotAllowed, guardFetch } from './guard.ts';
import { MemoryStorage } from './memory-storage.ts';
import { asksForRamOnly } from './ram-only.ts';

const setup = () => {
  const sent: string[] = [];
  const blocked: string[] = [];
  const fetch = guardFetch(
    async (input) => {
      sent.push(input instanceof Request ? input.url : String(input));
      return new Response('ok');
    },
    {
      page: 'https://latex.example.org/app/',
      origins: ['https://doi.org'],
      organisation: 'Example Institute',
      onBlocked: (host) => blocked.push(host),
    }
  );
  return { fetch, sent, blocked };
};

test('requests the policy allows, and the app’s own, go through', async () => {
  const { fetch, sent, blocked } = setup();
  await fetch('https://doi.org/10.1/x');
  await fetch(new URL('https://latex.example.org/app/dict.dic'));
  await fetch('assets/en.aff');
  await fetch(new Request('https://doi.org/10.1/y'));
  await fetch('data:text/plain,hi');
  await fetch('blob:https://latex.example.org/1234');
  assert.strictEqual(sent.length, 6);
  assert.deepStrictEqual(blocked, []);
});

test('anything else is refused before it is sent, and says by whom', async () => {
  const { fetch, sent, blocked } = setup();
  await assert.rejects(
    fetch('https://api.openalex.org/works'),
    (e) =>
      e instanceof NotAllowed &&
      e.message ===
        'Example Institute’s settings don’t allow requests to api.openalex.org.'
  );
  await assert.rejects(fetch(new Request('https://doi.org.example.com/')));
  assert.deepStrictEqual(sent, []);
  assert.deepStrictEqual(blocked, ['api.openalex.org', 'doi.org.example.com']);
});

test('the stand-in for localStorage behaves like it', () => {
  const s = new MemoryStorage();
  assert.strictEqual(s.getItem('a'), null);
  s.setItem('a', '1');
  s.setItem('b', String(2));
  assert.strictEqual(s.getItem('b'), '2');
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s.key(0), 'a');
  assert.strictEqual(s.key(9), null);
  s.removeItem('a');
  assert.strictEqual(s.getItem('a'), null);
  s.clear();
  assert.strictEqual(s.length, 0);
});

test('a tab is RAM-only when its address or the policy says so', () => {
  assert.ok(!asksForRamOnly('', null));
  assert.ok(asksForRamOnly('?ram-only', null));
  assert.ok(asksForRamOnly('?x=1&ram-only=1', null));
  assert.ok(asksForRamOnly('?ram-only', { storage: 'browser' }));
  assert.ok(asksForRamOnly('', { storage: 'memory' }));
});
