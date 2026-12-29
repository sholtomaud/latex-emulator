import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { keychain } from './keychain.ts';
import type { Run } from './keychain.ts';

const ORIGIN = 'https://latex.example.org';
type Reply = { code: number; out?: string; err?: string };

/** Records each program run, and answers in turn. */
function fake(replies: Reply[]) {
  const ran: { program: string; args: string[]; input: string }[] = [];
  const run: Run = async (program, args, input) => {
    ran.push({ program, args, input });
    const { code, out = '', err = '' } = replies.shift()!;
    return { code, out, err };
  };
  return { run, ran };
}
const KEY = Buffer.alloc(32, 7).toString('base64');

describe('the operating system’s keychain', () => {
  for (const [platform, missing] of [
    ['darwin', { code: 44, err: 'could not be found' }],
    ['linux', { code: 1 }],
    ['win32', { code: 3 }],
  ] as const) {
    it(`${platform}: a key is made once, checked, and never put on a command line`, async () => {
      const f = fake([missing, { code: 0 }, { code: 0, out: `${KEY}\n` }]);
      const k = keychain(platform, f.run, () => KEY)!;
      assert.equal(await k.key(ORIGIN, true), KEY);
      assert.equal(f.ran.length, 3);
      assert.ok(f.ran[1].input.includes(KEY));
      for (const r of f.ran)
        assert.ok(!r.args.join(' ').includes(KEY), r.args.join(' '));
    });

    it(`${platform}: one that is there is used; one that isn’t is said`, async () => {
      const f = fake([{ code: 0, out: KEY }, missing]);
      const k = keychain(platform, f.run, () => 'never')!;
      assert.equal(await k.key(ORIGIN, true), KEY);
      assert.equal(await k.key(ORIGIN, false), null);
      assert.equal(f.ran.length, 2);
    });

    it(`${platform}: a failure isn’t taken for a missing key`, async () => {
      const locked = { code: 1, err: 'Cannot autolaunch D-Bus' };
      const f = fake([platform === 'win32' ? { code: 1 } : locked]);
      await assert.rejects(
        keychain(platform, f.run, () => KEY)!.key(ORIGIN, true)
      );
      assert.equal(f.ran.length, 1);
    });
  }

  it('a key that doesn’t come back as it was stored is an error', async () => {
    const f = fake([{ code: 1 }, { code: 0 }, { code: 0, out: 'other' }]);
    await assert.rejects(
      keychain('linux', f.run, () => KEY)!.key(ORIGIN, true),
      /didn’t keep/
    );
  });

  it('nothing but an origin becomes part of a command', async () => {
    for (const bad of ['https://a.example"; x', 'https://a.example/x', 'a'])
      await assert.rejects(
        keychain('darwin', fake([]).run, () => KEY)!.key(bad, true),
        /origin/
      );
  });

  it('other systems have none', () => {
    assert.equal(
      keychain('freebsd', fake([]).run, () => KEY),
      null
    );
  });
});
