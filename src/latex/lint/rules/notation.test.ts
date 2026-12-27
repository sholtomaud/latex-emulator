import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { symbolNotation } from './symbol-notation.ts';
import { subscriptFont } from './subscript-font.ts';
import { symbolRedefined } from './symbol-redefined.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/symbol-notation', () => {
  test('one vector written with an arrow and in bold', () => {
    const src = '$\\vec{x}$, $\\mathbf{x}$, $\\mathbf x$ and $\\mathbf{y}$';
    const ds = check(symbolNotation, src);
    assert.deepEqual(covered(src, ds), ['\\mathbf{x}']);
    assert.match(ds[0].message, /\\vec\{x\}/);
  });

  test('two forms of one Greek letter', () => {
    const src = '$\\epsilon > 0$ and $\\varepsilon < 1$';
    assert.deepEqual(covered(src, check(symbolNotation, src)), [
      '\\varepsilon',
    ]);
  });

  test('one notation, plain components and different letters pass', () => {
    for (const src of [
      '$\\mathbf{x}$ and $\\boldsymbol{x}$',
      '$\\mathbf{x} = (x_1, x_2)$',
      '$\\vec{x}$ and $\\mathbf{A}$',
      '$\\epsilon$ and $\\phi$',
    ])
      assert.deepEqual(check(symbolNotation, src), [], src);
  });
});

describe('lint/subscript-font', () => {
  test('a word in italics where it is upright elsewhere', () => {
    const src = '$x_{\\mathrm{max}} > y_{max}$ and $z_{\\mathrm{max}}$';
    const ds = check(subscriptFont, src);
    assert.deepEqual(covered(src, ds), ['{max}']);
    assert.equal(
      applyFix(src, ds[0]),
      src.replace('{max}$', '{\\mathrm{max}}$')
    );
  });

  test('\\max counts as upright, whichever comes first', () => {
    const src = '$y_{max}$ and $x_\\max$';
    const ds = check(subscriptFont, src);
    assert.equal(applyFix(src, ds[0]), '$y_{\\max}$ and $x_\\max$');
  });

  test('indices and consistent words pass', () => {
    for (const src of [
      '$a_{ij} + b_{ij}$',
      '$x_{max} + y_{max}$',
      '$x_{\\text{max}} + y_{\\text{max}} + z_{min}$',
      '$x_i$',
    ])
      assert.deepEqual(check(subscriptFont, src), [], src);
  });
});

describe('lint/symbol-redefined', () => {
  test('one symbol given two meanings', () => {
    const src =
      'Here $m$ denotes the mass of the body.\n\nLater, where $m$ is the number of samples, it fails.';
    const ds = check(symbolRedefined, src);
    assert.deepEqual(covered(src, ds), ['$m$']);
    assert.ok(ds[0].range.start > 40);
    assert.match(ds[0].message, /mass of the body/);
    assert.match(ds[0].message, /number of samples/);
  });

  test('“the number of …” is about what is counted', () => {
    const src =
      '$n$ denotes the number of samples. $n$ denotes the number of features.';
    assert.equal(check(symbolRedefined, src).length, 1);
  });

  test('the same meaning again, descriptions and other symbols pass', () => {
    for (const src of [
      '$m$ denotes the mass. $m$ represents the total mass of it.',
      '$n$ denotes the number of samples. $n$ denotes the sample size.',
      '$m$ denotes the mass. Clearly $m$ is the largest value.',
      '$m_1$ denotes the mass. $m_2$ denotes the charge.',
      '$m$ denotes $x$. $m$ denotes the mass.',
      '$m + n$ denotes the sum. $m + n$ denotes the charge.',
    ])
      assert.deepEqual(check(symbolRedefined, src), [], src);
  });
});
