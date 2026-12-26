import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { undefinedSymbol } from './undefined-symbol.ts';
import { check, covered } from '../test-helpers.ts';

describe('lint/undefined-symbol', () => {
  test('a symbol only ever seen in displayed equations, once', () => {
    const src =
      'Energy is \\[E = m c^2 + \\lambda m\\] where $c$ is the speed of light.';
    const ds = check(undefinedSymbol, src);
    assert.deepEqual(covered(src, ds), ['m', '\\lambda']);
    assert.match(ds[0].message, /\$m\$/);
  });

  test('accents and fonts don’t make another symbol', () => {
    const src = '\\[y = \\mathbf{x} + \\hat b\\] with $x$ and $b$ given.';
    assert.deepEqual(check(undefinedSymbol, src), []);
  });

  test('left sides, indices, bound variables and constants are defined', () => {
    for (const src of [
      '\\[f(x) = x^2\\]',
      '\\begin{align}a &= 1\\\\ b &= a\\end{align}',
      '\\[y = \\sum_{i=1}^{n} i\\]',
      '\\[\\sum_{k=1}^{n} k = \\frac{n}{2}\\]',
      '\\[y = \\int_0^1 t^2 \\, dt\\]',
      '\\[y = \\int_0^1 t^2 \\,\\mathrm{d}t\\]',
      '\\[y = 2\\pi e\\]',
      '\\[y = \\sin 2 + \\mathrm{const} + \\mathbb{R}\\]',
      '\\[A \\subset B \\iff \\forall z\\, z = 1\\] $B$',
      '\\[y = k x \\quad\\text{where } k, x \\text{ are given}\\]',
      '\\[a + b\\]',
      '\\newcommand{\\st}{q}\\[y = q\\]',
      '\\[y = m\\] where m is the mass',
      '\\begin{equation}y = 1\\label{abc}\\end{equation}',
    ])
      assert.deepEqual(check(undefinedSymbol, src), [], src);
  });
});
