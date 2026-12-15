import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { displayDollars } from './display-dollars.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/display-dollars', () => {
  test('$$…$$ becomes \\[…\\]', () => {
    const src = 'Then $$x^2$$ follows.';
    const ds = check(displayDollars, src);
    assert.deepEqual(covered(src, ds), ['$$x^2$$']);
    assert.equal(ds[0].code, 'lint/display-dollars');
    assert.equal(applyFix(src, ds[0]), 'Then \\[x^2\\] follows.');
  });

  test('found inside other environments; $…$ and \\[…\\] pass', () => {
    assert.equal(
      check(displayDollars, '\\begin{center}$$a$$\\end{center}').length,
      1
    );
    for (const src of ['$a$', '\\[a\\]'])
      assert.deepEqual(check(displayDollars, src), [], src);
  });

  test('an unclosed $$ gets no fix', () => {
    const [d] = check(displayDollars, 'x $$a');
    assert.equal(d.fixes, undefined);
  });
});
