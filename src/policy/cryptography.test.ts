import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

/**
 * docs/cryptography.md is a statement to security teams, so it must name
 * every file that uses cryptography or random numbers (#104).
 */
const root = new URL('../../', import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, root), 'utf8');

const USES =
  /\bsubtle\b|getRandomValues|node:crypto|random-generator|Math\.random/;

test('the cryptography statement names every file that uses any, and no others', () => {
  const using = ['src', 'zotero-plugin/src']
    .flatMap((dir) =>
      fs
        .readdirSync(new URL(dir, root), { recursive: true })
        .map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`)
    )
    .filter((f) => f.endsWith('.ts') && !/\.(test|d)\.ts$/.test(f))
    .filter((f) => USES.test(read(f)));
  const listed = [
    ...read('docs/cryptography.md').matchAll(/^\| `([^`]+\.ts)` +\|/gm),
  ].map((m) => m[1]);
  assert.deepStrictEqual(listed.toSorted(), using.toSorted());
});
