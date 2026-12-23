import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EmbedImages } from './embed-images.ts';

const png = (w: number, h: number) => {
  // A PNG signature and IHDR chunk are all imageInfo reads.
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  b.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return new Blob([b], { type: 'image/png' });
};

test('reads each image once and gives the renderer its size and a URL', async () => {
  let made = 0;
  const images = new EmbedImages(
    () => `blob:${++made}`,
    () => {}
  );
  const a = png(20, 10);
  const out = await images.update({ 'figures/a.png': a });
  assert.equal(out['figures/a.png']?.url, 'blob:1');
  assert.equal(out['figures/a.png']?.info.type, 'png');
  const again = await images.update({ 'figures/a.png': a });
  assert.equal(again['figures/a.png']?.url, 'blob:1');
  assert.equal(made, 1);
});

test('a new blob under the same name gets a new URL; the old one is revoked', async () => {
  const revoked: string[] = [];
  let made = 0;
  const images = new EmbedImages(
    () => `blob:${++made}`,
    (u) => revoked.push(u)
  );
  await images.update({ 'a.png': png(1, 1) });
  const out = await images.update({ 'a.png': png(2, 2) });
  assert.equal(out['a.png']?.url, 'blob:2');
  assert.deepEqual(revoked, ['blob:1']);
});

test('a file pdflatex cannot include is left out', async () => {
  const images = new EmbedImages(
    () => 'blob:x',
    () => {}
  );
  const out = await images.update({ 'a.png': new Blob(['nope']) });
  assert.deepEqual(out, {});
});

test('an SVG is given its size and an SVG type, which <img> needs', async () => {
  const types: string[] = [];
  const images = new EmbedImages(
    (b) => {
      types.push(b.type);
      return 'blob:svg';
    },
    () => {}
  );
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"/>';
  const out = await images.update({ 'a.svg': new Blob([svg]) });
  assert.deepEqual(out['a.svg'], {
    url: 'blob:svg',
    info: { type: 'svg', widthBp: 72, heightBp: 36 },
  });
  assert.deepEqual(types, ['image/svg+xml']);
});

test('overlapping updates run in order: the latest keeps its URLs', async () => {
  const live = new Set<string>();
  let made = 0;
  const images = new EmbedImages(
    () => {
      const url = `blob:${++made}`;
      live.add(url);
      return url;
    },
    (u) => live.delete(u)
  );
  // The first image is slower to read than the one that replaces it.
  const slow = png(1, 1);
  const read = slow.arrayBuffer.bind(slow);
  slow.arrayBuffer = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return read();
  };
  const first = images.update({ 'a.png': slow });
  const second = images.update({ 'a.png': png(2, 2) });
  await first;
  const url = (await second)['a.png']!.url;
  assert.deepEqual([...live], [url]);
});

test('an image that cannot be read fails its own update, not the next', async () => {
  const images = new EmbedImages(
    () => 'blob:x',
    () => {}
  );
  const bad = png(1, 1);
  bad.arrayBuffer = () => Promise.reject(new Error('gone'));
  await assert.rejects(images.update({ 'a.png': bad }), /gone/);
  assert.ok((await images.update({ 'a.png': png(1, 1) }))['a.png']);
});
