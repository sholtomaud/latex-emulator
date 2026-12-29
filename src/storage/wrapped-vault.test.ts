import test from 'node:test';
import assert from 'node:assert/strict';
import { KeyUnavailable, wrappedBackend } from './wrapped-vault.ts';
import type { KeySource, WrappedRow } from './wrapped-vault.ts';

const row = () => {
  let kept: WrappedRow | undefined;
  return {
    get: async () => kept,
    put: async (r: WrappedRow) => void (kept = r),
    delete: async () => void (kept = undefined),
    now: () => kept,
  };
};
const secret = (n: number) => new Uint8Array(32).fill(n);
/** A passkey, or the keychain: gives the same secret for the same id. */
const source = (n = 1): KeySource & { asked: string[] } => {
  const asked: string[] = [];
  return {
    asked,
    create: async () => {
      asked.push('create');
      return { id: 'key-1', secret: secret(n) };
    },
    get: async (id) => {
      asked.push(`get ${id}`);
      return secret(n);
    },
  };
};

test('what is saved opens again in another session, asking once', async () => {
  const kv = row();
  const first = source();
  const vault = wrappedBackend('passkey', kv, first);
  assert.equal(await vault.load(), null);
  await vault.save('{"a":"secret-1"}');
  await vault.save('{"a":"secret-2"}');
  // Made once; the key is held for the session.
  assert.deepEqual(first.asked, ['create']);
  assert.ok(
    !new TextDecoder('latin1').decode(kv.now()!.data).includes('secret')
  );

  const later = source();
  const again = wrappedBackend('passkey', kv, later);
  assert.equal(await again.load(), '{"a":"secret-2"}');
  await again.save('{"a":"3"}');
  assert.equal(await again.load(), '{"a":"3"}');
  assert.deepEqual(later.asked, ['get key-1']);
});

test('each save has a nonce of its own', async () => {
  const kv = row();
  const vault = wrappedBackend('passkey', kv, source());
  await vault.save('x');
  const one = kv.now()!.iv;
  await vault.save('x');
  assert.notDeepEqual(one, kv.now()!.iv);
});

test('another key, or a changed row, opens nothing and loses nothing', async () => {
  const kv = row();
  await wrappedBackend('passkey', kv, source(1)).save('x');
  const before = kv.now()!;
  await assert.rejects(
    wrappedBackend('passkey', kv, source(2)).load(),
    KeyUnavailable
  );
  assert.equal(kv.now(), before);
  // The id is authenticated too.
  await kv.put({ ...before, id: 'key-2' });
  await assert.rejects(
    wrappedBackend('passkey', kv, source(1)).load(),
    KeyUnavailable
  );
});

test('a refused key is asked for again next time; saving first opens what is there', async () => {
  const kv = row();
  await wrappedBackend('keychain', kv, source()).save('old');
  let refuse = true;
  const vault = wrappedBackend('keychain', kv, {
    ...source(),
    get: async () => {
      if (refuse) throw new KeyUnavailable('not now');
      return secret(1);
    },
  });
  await assert.rejects(vault.load(), /not now/);
  await assert.rejects(vault.save('new'), /not now/);
  refuse = false;
  assert.equal(await vault.load(), 'old');
});

test('clearing forgets the row and the key', async () => {
  const kv = row();
  const from = source();
  const vault = wrappedBackend('passkey', kv, from);
  await vault.save('x');
  await vault.clear!();
  assert.equal(kv.now(), undefined);
  assert.equal(await vault.load(), null);
  await vault.save('y');
  assert.deepEqual(from.asked, ['create', 'create']);
});
