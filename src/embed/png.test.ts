import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageInfo, naturalSizeBp } from '../images/header.ts';
import { crc32 } from '../util/zip.ts';
import { rasterSize, withResolution } from './png.ts';

const u32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => {
  const body = [...[...type].map((c) => c.charCodeAt(0)), ...data];
  return [...u32(data.length), ...body, ...u32(crc32(Uint8Array.from(body)))];
};
const png = (w: number, h: number) =>
  Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', [0]),
    ...chunk('IEND', []),
  ]);

test('the PNG of an SVG has its size in pdfTeX', () => {
  const size = rasterSize({ widthBp: 480, heightBp: 240 });
  assert.deepEqual(size, { width: 2000, height: 1000, dpi: 300 });
  const out = withResolution(png(size.width, size.height), size.dpi);
  const info = imageInfo(out);
  assert.ok(info);
  assert.deepEqual(naturalSizeBp(info), { width: 480, height: 240 });
});

test('the rest of the file is unchanged, and the new chunk’s CRC is right', () => {
  const before = png(3, 2);
  const out = withResolution(before, 300);
  assert.deepEqual(out.slice(0, 33), before.slice(0, 33));
  assert.deepEqual(out.slice(33 + 21), before.slice(33));
  assert.equal(
    new DataView(out.buffer).getUint32(33 + 17),
    crc32(out.slice(33 + 4, 33 + 17))
  );
});

test('a very large figure gets fewer dots per inch, not a different size', () => {
  const size = rasterSize({ widthBp: 7200, heightBp: 720 });
  assert.deepEqual(size, { width: 8100, height: 810, dpi: 81 });
});
