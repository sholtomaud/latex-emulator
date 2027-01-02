import assert from 'node:assert';
import { describe, test } from 'node:test';
import { Assembler, pack, pieces, unpack } from './frames.ts';
import {
  channelOf,
  codeChannel,
  codeLink,
  fromBase64Url,
  newCode,
  newHalf,
  readCode,
  toBase64Url,
} from './keys.ts';
import { Guest, Host, deviceName } from './pairing.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);

describe('codes', () => {
  test('a link carries a new secret after the #', () => {
    const code = newCode();
    const link = codeLink('https://example.org/app/#old', code);
    assert.strictEqual(link, `https://example.org/app/#pair=1.${code}`);
    assert.strictEqual(readCode(link), code);
    assert.strictEqual(readCode(` ${code} `), code);
    assert.notStrictEqual(newCode(), code);
    for (const bad of ['', '#pair=2.x', `${link}x`, '#doc=1.abc'])
      assert.strictEqual(readCode(bad), null);
  });

  test('base64url both ways', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
    assert.deepStrictEqual(fromBase64Url(toBase64Url(bytes)), bytes);
    assert.strictEqual(fromBase64Url('a b'), null);
    assert.strictEqual(fromBase64Url('a'), null);
  });
});

describe('a channel', () => {
  test('opens only what its own sender sealed', async () => {
    const code = newCode();
    const [a, b] = [await codeChannel(code), await codeChannel(code)];
    const other = await codeChannel(newCode());
    assert.match(a.room, /^[0-9a-f]{32}$/);
    assert.strictEqual(a.room, b.room);
    assert.notStrictEqual(a.room, other.room);
    const sealed = await a.seal('host', utf8('hello'));
    assert.deepStrictEqual(await b.open('host', sealed), utf8('hello'));
    assert.strictEqual(await b.open('guest', sealed), null);
    assert.strictEqual(await other.open('host', sealed), null);
    sealed[sealed.length - 1] ^= 1;
    assert.strictEqual(await b.open('host', sealed), null);
    assert.strictEqual(await b.open('host', new Uint8Array(3)), null);
  });

  test('carries long messages in pieces', async () => {
    const channel = await codeChannel(newCode());
    // Random, so that it doesn't deflate to one piece.
    const message = {
      text: toBase64Url(crypto.getRandomValues(new Uint8Array(50_000))),
    };
    const bytes = await pack(channel, 'a', message);
    const cut = [...pieces(bytes)];
    assert.ok(cut.length > 1);
    const assembler = new Assembler();
    assert.strictEqual(assembler.take(new Uint8Array(0)), null);
    for (let turn = 0; turn < 2; turn++) {
      const whole = cut.map((p) => assembler.take(p)).at(-1)!;
      assert.deepStrictEqual(await unpack(channel, 'a', whole), message);
    }
    assert.strictEqual(await unpack(channel, 'b', bytes), null);
    const junk = await channel.seal('a', utf8('not deflated'));
    assert.strictEqual(await unpack(channel, 'a', junk), null);
  });

  test('refuses a message without end', () => {
    const assembler = new Assembler();
    const piece = new Uint8Array(16 * 1024 * 1024);
    assert.throws(() => {
      for (let i = 0; i < 6; i++) assembler.take(piece);
    }, /too long/);
  });
});

describe('pairing', () => {
  const me = { id: '11111111-1111-4111-8111-111111111111', name: 'Mac' };
  const you = { id: '22222222-2222-4222-8222-222222222222', name: 'iPhone' };

  async function sides(code = newCode()) {
    const channel = await codeChannel(code);
    const sent: { host: Uint8Array[]; guest: Uint8Array[] } = {
      host: [],
      guest: [],
    };
    const host = new Host({
      code,
      channel,
      me,
      send: (b) => sent.host.push(b),
    });
    const guest = new Guest({
      code,
      channel,
      me: you,
      send: (b) => sent.guest.push(b),
    });
    return { code, channel, host, guest, sent };
  }

  test('both arrive at one secret, which the code alone doesn’t give', async () => {
    const { code, host, guest, sent } = await sides();
    await guest.join();
    const phone = await host.receive(sent.guest[0]);
    const mac = await guest.receive(sent.host[0]);
    assert.strictEqual(phone!.name, 'iPhone');
    assert.strictEqual(mac!.id, me.id);
    const room = (await channelOf(phone!.secret)).room;
    assert.strictEqual(room, (await channelOf(mac!.secret)).room);
    assert.notStrictEqual(room, (await codeChannel(code)).room);
    // Asked again, because the answer was lost: answered, not paired twice.
    assert.strictEqual(await host.receive(sent.guest[0]), null);
    assert.strictEqual(sent.host.length, 2);
  });

  test('a code pairs one device', async () => {
    const { code, channel, host, guest, sent } = await sides();
    await guest.join();
    await host.receive(sent.guest[0]);
    const late: Uint8Array[] = [];
    await new Guest({
      code,
      channel,
      me: { id: '33333333-3333-4333-8333-333333333333', name: 'Other' },
      send: (b) => late.push(b),
    }).join();
    assert.strictEqual(await host.receive(late[0]), null);
    assert.strictEqual(sent.host.length, 1);
  });

  test('nonsense pairs nothing', async () => {
    const { channel, host, guest } = await sides();
    for (const m of [
      7,
      null,
      { id: 'x', name: 'n', key: 'k' },
      { id: you.id, name: 3, key: 'k' },
      { ...me, key: 'AAAA' },
      { ...you, key: 'AAAA' },
      { ...you, key: '!' },
    ]) {
      assert.strictEqual(
        await host.receive(await pack(channel, 'guest', m)),
        null
      );
      assert.strictEqual(
        await guest.receive(await pack(channel, 'host', m)),
        null
      );
    }
    assert.strictEqual(await (await newHalf()).finish('!', '!'), null);
  });

  test('names a device from its browser', () => {
    for (const [agent, touch, name] of [
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 19)', true, 'iPhone'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X)', true, 'iPad'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X)', false, 'Mac'],
      ['Mozilla/5.0 (Linux; Android 16) Mobile', true, 'Android phone'],
      ['Mozilla/5.0 (Linux; Android 16)', true, 'Android tablet'],
      ['Mozilla/5.0 (Windows NT 10.0)', false, 'Windows computer'],
      ['Mozilla/5.0 (X11; CrOS)', false, 'Chromebook'],
      ['Mozilla/5.0 (X11; Linux)', false, 'Linux computer'],
      ['?', false, 'Another device'],
    ] as const)
      assert.strictEqual(deviceName(agent, touch), name);
  });
});
