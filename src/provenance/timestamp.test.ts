import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBase64, fromHex, toHex } from './bytes.ts';
import { der, readDer } from './der.ts';
import {
  AUTHORITY,
  evidence,
  newNonce,
  proves,
  readTimestampReply,
  requestTimestamp,
  timestampRequest,
  utc,
} from './timestamp.ts';
import { HELLO, REFUSED, REPLY, RANDOM } from './test-timestamp.ts';

const AT = Date.parse('2026-12-28T12:58:15Z');

describe('DER', () => {
  test('long lengths go out and come back', () => {
    for (const size of [0, 127, 128, 255, 256, 70_000]) {
      const [node, ...rest] = readDer(der(0x04, new Uint8Array(size)));
      assert.equal(rest.length, 0);
      assert.equal(node.tag, 0x04);
      assert.equal(node.body.length, size);
    }
  });
  test('a value cut short, or with no definite length, is refused', () => {
    for (const hex of ['30', '3005aa', '3080', '308500000000', '3082ff'])
      assert.throws(() => readDer(fromHex(hex)), /DER/, hex);
  });
});

test('the request is what openssl ts -query reads as sha256, nonce, certReq', () => {
  assert.equal(
    toHex(timestampRequest(HELLO, fromHex('0102030405060708'))),
    `30430201013031300d060960864801650304020105000420${HELLO}020801020304050607080101ff`
  );
  // Positive, and never shorter than the authority will send back.
  assert.equal(
    toHex(newNonce(fromHex('ff00000000000000ff'))),
    '7f00000000000000'
  );
  assert.equal(
    toHex(newNonce(fromHex('0000000000000000'))),
    '4000000000000000'
  );
});

describe('readTimestampReply', () => {
  test('openssl’s reply', () => {
    assert.deepEqual(readTimestampReply(fromBase64(REPLY)), {
      sha256: HELLO,
      at: AT,
      nonce: '4102030405060708',
    });
  });
  test('a refusal says why', () => {
    assert.throws(
      () => readTimestampReply(fromBase64(REFUSED)),
      /refused to make a timestamp: Message digest algorithm is not supported\./
    );
  });
  test('anything else is not a timestamp', () => {
    for (const hex of ['', '3000', '0500', '30053003020100', '3003020100'])
      assert.throws(() => readTimestampReply(fromHex(hex)), Error, hex);
  });
});

describe('requestTimestamp', () => {
  const answering = (
    reply: BodyInit,
    { status = 200, chain = 'x', chainStatus = 200 } = {}
  ) => {
    const calls: { url: string; init: RequestInit }[] = [];
    return {
      calls,
      random: () => RANDOM,
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return url === AUTHORITY.url
          ? new Response(reply, { status })
          : new Response(chain, { status: chainStatus });
      },
    };
  };
  const bytes = fromBase64(REPLY) as Uint8Array<ArrayBuffer>;
  const pem = '-----BEGIN CERTIFICATE-----\nabc\n';

  test('sends the hash and nothing about the document', async () => {
    const a = answering(bytes, { chain: pem });
    assert.deepEqual(await requestTimestamp(HELLO, a), {
      authority: 'timestamp.sigstore.dev',
      at: AT,
      reply: REPLY,
      chain: pem,
    });
    const [{ init }] = a.calls;
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(
      toHex(init.body as Uint8Array),
      toHex(timestampRequest(HELLO, RANDOM))
    );
  });
  test('without the certificates the timestamp is still kept', async () => {
    for (const a of [
      answering(bytes, { chainStatus: 500 }),
      answering(bytes, { chain: '<html>' }),
    ])
      assert.equal((await requestTimestamp(HELLO, a)).chain, undefined);
  });
  test('a reply to another request is not kept', async () => {
    await assert.rejects(
      requestTimestamp('0'.repeat(64), answering(bytes)),
      /for something else/
    );
    await assert.rejects(
      requestTimestamp(HELLO, {
        ...answering(bytes),
        random: () => new Uint8Array(8),
      }),
      /for something else/
    );
  });
  test('no answer, or not one of a timestamp authority', async () => {
    await assert.rejects(
      requestTimestamp(HELLO, answering('', { status: 503 })),
      /No answer from the timestamp authority/
    );
    await assert.rejects(
      requestTimestamp(HELLO, answering('<html>')),
      /not a timestamp/
    );
    await assert.rejects(
      requestTimestamp(HELLO, answering(fromBase64(REFUSED) as BodyInit)),
      /refused/
    );
  });
});

test('a stored proof is only good for its own hash and time', () => {
  const proof = { authority: 'x', at: AT, reply: REPLY };
  assert.equal(proves(proof, HELLO), true);
  assert.equal(proves(proof, '0'.repeat(64)), false);
  assert.equal(proves({ ...proof, at: AT - 1 }, HELLO), false);
  assert.equal(proves({ ...proof, reply: '!' }, HELLO), false);
});

test('the evidence can be checked without the app', () => {
  assert.equal(utc(AT), '28 December 2026, 12:58:15 UTC');
  const text = (files: { path: string; bytes: Uint8Array }[], path: string) =>
    new TextDecoder().decode(files.find((f) => f.path === path)!.bytes);
  const proof = { authority: 'tsa.org', at: AT, reply: REPLY };
  const files = evidence('p-v0.1.0.tex', 'hello\n', HELLO, {
    ...proof,
    chain: 'PEM',
  });
  assert.deepEqual(
    files.map((f) => f.path),
    ['p-v0.1.0.tex', 'p-v0.1.0.tex.tsr', 'certificates.pem', 'README.txt']
  );
  assert.equal(text(files, 'p-v0.1.0.tex'), 'hello\n');
  assert.match(
    text(files, 'README.txt'),
    /openssl ts -verify -data p-v0\.1\.0\.tex -in p-v0\.1\.0\.tex\.tsr -CAfile certificates\.pem/
  );
  const bare = evidence('p.tex', 'hello\n', HELLO, proof);
  assert.equal(bare.length, 3);
  assert.match(text(bare, 'README.txt'), /<certificates of tsa\.org>/);
});
