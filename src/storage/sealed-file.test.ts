import test from 'node:test';
import assert from 'node:assert';
import { MIN_PASSPHRASE, isSealed, seal, unseal } from './sealed-file.ts';

const PASS = 'correct horse battery';
const bytes = new TextEncoder().encode('the workspace');
// Few rounds, so the tests are quick; the default is checked below.
const quick = { iterations: 1000 };

test('a sealed file opens with its passphrase only', async () => {
  const sealed = await seal(bytes, PASS, quick);
  assert.ok(isSealed(sealed));
  assert.ok(!isSealed(bytes));
  assert.deepStrictEqual(await unseal(sealed, PASS), bytes);
  await assert.rejects(unseal(sealed, 'wrong horse battery'), /passphrase/);
  assert.ok(!new TextDecoder().decode(sealed).includes('workspace'));
});

test('the same passphrase typed on another system is the same', async () => {
  // é as one character, and as e with an accent.
  const sealed = await seal(bytes, 'caf\u00e9 caf\u00e9 caf\u00e9', quick);
  assert.deepStrictEqual(
    await unseal(sealed, 'cafe\u0301 cafe\u0301 cafe\u0301'),
    bytes
  );
});

test('every file has its own salt and nonce', async () => {
  const a = await seal(bytes, PASS, quick);
  const b = await seal(bytes, PASS, quick);
  assert.notDeepStrictEqual(a.slice(16, 44), b.slice(16, 44));
});

test('a change anywhere is noticed, the header included', async () => {
  const sealed = await seal(bytes, PASS, quick);
  for (const at of [15, 20, 40, sealed.length - 1]) {
    const bad = sealed.slice();
    bad[at] ^= 1;
    await assert.rejects(unseal(bad, PASS));
  }
  await assert.rejects(unseal(sealed.slice(0, 30), PASS), /damaged/);
  await assert.rejects(unseal(bytes, PASS), /isn’t an encrypted/);
});

test('a file can’t ask for endless work', async () => {
  const sealed = await seal(bytes, PASS, quick);
  new DataView(sealed.buffer).setUint32(12, 0xffffffff);
  await assert.rejects(unseal(sealed, PASS), /damaged/);
});

test('a short passphrase is refused, and the default is slow to guess', async () => {
  await assert.rejects(
    seal(bytes, 'x'.repeat(MIN_PASSPHRASE - 1)),
    /at least 12/
  );
  const sealed = await seal(bytes, PASS);
  assert.strictEqual(new DataView(sealed.buffer).getUint32(12), 600_000);
  assert.deepStrictEqual(await unseal(sealed, PASS), bytes);
});
