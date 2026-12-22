import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractDataFonts } from './data-fonts.ts';

const name = (bytes: Uint8Array, ext: string) => `font-${bytes.length}.${ext}`;

test('moves each inlined font out of the stylesheet into a file beside it', () => {
  const ttf = Buffer.from('ttf bytes').toString('base64');
  const woff2 = Buffer.from('woff2!').toString('base64');
  const css = `@font-face{font-family:codicon;src:url("data:font/ttf;base64,${ttf}") format("truetype")}
@font-face{src:url(data:font/woff2;base64,${woff2})}`;
  const { css: out, files } = extractDataFonts(css, name);
  assert.equal(
    out,
    `@font-face{font-family:codicon;src:url("font-9.ttf") format("truetype")}
@font-face{src:url("font-6.woff2")}`
  );
  assert.deepEqual(
    files.map((f) => [f.fileName, Buffer.from(f.bytes).toString()]),
    [
      ['font-9.ttf', 'ttf bytes'],
      ['font-6.woff2', 'woff2!'],
    ]
  );
});

test('leaves a stylesheet with no inlined fonts, and other data: URLs, alone', () => {
  const css = `a{background:url(data:image/svg+xml;base64,PHN2Zy8+)}`;
  assert.deepEqual(extractDataFonts(css, name), { css, files: [] });
});

test('the same font inlined twice becomes one file', () => {
  const b64 = Buffer.from('same').toString('base64');
  const css = `x{src:url(data:font/ttf;base64,${b64})}y{src:url('data:font/ttf;base64,${b64}')}`;
  const { css: out, files } = extractDataFonts(css, name);
  assert.equal(out, `x{src:url("font-4.ttf")}y{src:url("font-4.ttf")}`);
  assert.equal(files.length, 1);
});
