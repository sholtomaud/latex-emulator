import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const manifest = JSON.parse(
  fs.readFileSync('public/manifest.webmanifest', 'utf8')
) as { icons: { src: string; sizes: string; type: string }[] };

describe('the app’s icons (#219)', () => {
  test('the letters are outlines: an SVG icon can’t load our fonts', () => {
    const svg = fs.readFileSync('public/favicon.svg', 'utf8');
    assert.equal((svg.match(/<path/g) ?? []).length, 2);
    assert.equal((svg.match(/<rect/g) ?? []).length, 1);
    assert.doesNotMatch(svg, /<text|font-family|href/);
  });

  test('each PNG in the manifest is the size it says', () => {
    const pngs = manifest.icons.filter((i) => i.type === 'image/png');
    assert.equal(pngs.length, 3);
    for (const { src, sizes } of pngs) {
      const png = fs.readFileSync(`public/${src}`);
      // The IHDR chunk's width and height.
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes);
    }
  });
});
