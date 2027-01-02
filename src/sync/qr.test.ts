import assert from 'node:assert';
import { test } from 'node:test';
import { sha256Hex } from '../workspace/versions.ts';
import { qrCode } from './qr.ts';

const LINK =
  'https://sholtomaud.github.io/latex-emulator/#pair=1.' +
  'aB3-_xYz9'.repeat(30);

test('makes the same squares as another implementation', async () => {
  // From Python's qrcode 8 (level M, byte mode), with the mask chosen here.
  for (const [length, width, hash] of [
    [1, 21, '9d1dde5ac05151b271c2996e12333f3fca2bed2f3d0037d2b3c103bd1e788a6f'],
    [
      40,
      29,
      'bcc2c226b31162443f2621f6f10fdf8e279af55275621d99c8b8c46c131c0223',
    ],
    [
      95,
      41,
      '41d619f2d0caac9221a83ad317bb4cfa0b1974018aa727975fb384c002d4437d',
    ],
    [
      152,
      49,
      '937844eda4873a21866124b9c71d2b2f9069f5ace96f552770a3e8703c3f1926',
    ],
    [
      213,
      57,
      '4cc368186096452d3644c20385ac33f9e0102845e9992010518cae02644499e8',
    ],
  ] as const) {
    const squares = qrCode(LINK.slice(0, length));
    assert.strictEqual(squares.length, width);
    const bits = squares.flat().map((dark) => (dark ? '1' : '0'));
    assert.strictEqual(await sha256Hex(bits.join('')), hash, `${length}`);
  }
});

test('refuses what does not fit', () => {
  assert.throws(() => qrCode(LINK.slice(0, 214)), /too long/);
});
