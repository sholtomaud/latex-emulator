import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { unnumberedReference } from './unnumbered-reference.ts';
import { unreferencedEquation } from './unreferenced-equation.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

describe('lint/unnumbered-reference', () => {
  test('a referenced label in an unnumbered equation, with a fix', () => {
    const src =
      '\\begin{equation*}\na = b \\label{eq:a}\n\\end{equation*}\nSee~\\eqref{eq:a}.';
    const ds = check(unnumberedReference, src);
    assert.deepEqual(covered(src, ds), ['\\label{eq:a}']);
    assert.equal(ds[0].severity, 'warning');
    assert.equal(
      applyFix(src, ds[0]),
      '\\begin{equation}\na = b \\label{eq:a}\n\\end{equation}\nSee~\\eqref{eq:a}.'
    );
  });

  test('\\[…\\] and $$…$$ become equation', () => {
    for (const [open, close] of [
      ['\\[', '\\]'],
      ['$$', '$$'],
    ]) {
      const src = `${open}a \\label{x}${close} \\ref{x}`;
      const [d] = check(unnumberedReference, src);
      assert.equal(
        applyFix(src, d),
        '\\begin{equation}a \\label{x}\\end{equation} \\ref{x}'
      );
    }
  });

  test('a \\nonumber row of an align, whose fix removes the \\nonumber', () => {
    const src =
      '\\begin{align}a &= b \\label{a}\\\\ c &= d \\label{c}\\nonumber\\end{align} \\ref{a} \\cref{b,c}';
    const ds = check(unnumberedReference, src);
    assert.deepEqual(covered(src, ds), ['\\label{c}']);
    assert.equal(applyFix(src, ds[0]), src.replace('\\nonumber', ''));
  });

  test('numbered, tagged, unreferenced and page references pass', () => {
    for (const src of [
      '\\begin{equation}a\\label{a}\\end{equation} \\ref{a}',
      '\\begin{equation*}a\\tag{A}\\label{a}\\end{equation*} \\ref{a}',
      '\\begin{equation*}a\\label{a}\\end{equation*}',
      '\\begin{equation*}a\\label{a}\\end{equation*} \\pageref{a}',
      '\\section{A}\\label{a} \\ref{a} \\[x\\]',
    ])
      assert.deepEqual(check(unnumberedReference, src), [], src);
  });
});

describe('lint/unreferenced-equation', () => {
  test('a labelled equation that nothing refers to', () => {
    const src =
      '\\begin{equation}a\\label{a}\\end{equation}\\begin{align}b\\label{b}\\\\c\\label{c}\\end{align} \\eqref{b}';
    const ds = check(unreferencedEquation, src);
    assert.deepEqual(covered(src, ds), ['\\label{a}', '\\label{c}']);
    assert.equal(ds[0].severity, 'info');
  });

  test('any command naming the label counts; unlabelled equations pass', () => {
    for (const src of [
      '\\begin{equation}a\\label{a}\\end{equation} \\eqref{a}',
      '\\begin{equation}a\\label{a}\\end{equation} \\Cref{b, a}',
      '\\begin{equation}a\\label{a}\\end{equation} \\myref{a}',
      '\\begin{equation}a\\end{equation}',
      '\\begin{equation*}a\\label{a}\\end{equation*}',
      '\\section{S}\\label{s}',
    ])
      assert.deepEqual(check(unreferencedEquation, src), [], src);
  });
});
