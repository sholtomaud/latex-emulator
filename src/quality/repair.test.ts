import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { analyze } from '../latex/analyze.ts';
import { replaceText } from '../changes/changes.ts';
import { introduced, repair } from './repair.ts';

const analyse = (s: string) => analyze(s).diagnostics;
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

/** A rule of our own: every match, with the replacement as its fix. */
const rule =
  (code: string, pattern: RegExp, text?: string) =>
  (s: string): Diagnostic[] =>
    [...s.matchAll(pattern)].map((m) => {
      const range = { start: m.index, end: m.index + m[0].length };
      return {
        range,
        code,
        severity: 'warning',
        message: code,
        source: 'lint',
        ...(text === undefined
          ? {}
          : { fixes: [{ title: 'Fix', edits: [{ range, text }] }] }),
      };
    });

describe('repair', () => {
  test('applies the rules’ fixes and checks the result', () => {
    const src = doc(
      'See Figure \\ref{f}... on pages 3-5.\n\n\\section{A}\\label{f}'
    );
    const r = repair(src, analyse);
    const after = replaceText(src, r.edits);
    assert.match(after, /Figure~\\ref\{f\}\\ldots/);
    assert.match(after, /3--5/);
    assert.equal(r.fixed, 3);
    assert.equal(r.refused, 0);
    assert.deepEqual(
      analyse(after).filter((d) => d.fixes),
      []
    );
  });

  test('a fix that causes another problem is left out; the others stay', () => {
    const rules = (s: string) => [
      ...rule('a', /a/g, 'b')(s),
      ...rule('x', /x/g, '!!')(s),
      ...rule('bang', /!/g)(s),
    ];
    const r = repair('a a x a', rules);
    assert.equal(replaceText('a a x a', r.edits), 'b b x b');
    assert.deepEqual([r.fixed, r.refused], [3, 1]);
  });

  test('goes on when a fix uncovers another, and gives the edits as one', () => {
    // -> becomes =, and == then becomes a single =.
    const rules = (s: string) => [
      ...rule('arrow', /->/g, '=')(s),
      ...rule('arrow', /==/g, '~')(s),
    ];
    const src = 'one ->-> two -> end';
    const r = repair(src, rules);
    assert.equal(replaceText(src, r.edits), 'one ~ two = end');
    assert.deepEqual(r.edits, [
      { start: 4, end: 8, text: '~' },
      { start: 13, end: 15, text: '=' },
    ]);
  });

  test('two rules with a fix for the same text: one is applied', () => {
    const rules = (s: string) => [
      ...rule('a', /ab/g, 'c')(s),
      ...rule('b', /b/g, '')(s),
    ];
    const r = repair('ab', rules);
    assert.equal(replaceText('ab', r.edits), 'c');
  });

  test('guesses (spelling, syntax, a choice of fixes) are never applied', () => {
    const guess = (s: string): Diagnostic[] =>
      rule('spell', /teh/g, 'the')(s).map((d) => ({ ...d, source: 'spell' }));
    const choice = (s: string) =>
      rule(
        'two',
        /q/g,
        'r'
      )(s).map((d) => ({
        ...d,
        fixes: [...d.fixes!, ...d.fixes!],
      }));
    const r = repair('teh q', (s) => [...guess(s), ...choice(s)]);
    assert.deepEqual(r, { edits: [], fixed: 0, refused: 0 });
  });
});

describe('introduced', () => {
  test('names what an edit made worse, not what was there', () => {
    const a = doc('One... two.');
    const b = doc('One... two... \\foo');
    const found = introduced(analyse(a), a, analyse(b), b);
    assert.deepEqual(found.map((d) => d.code).sort(), [
      'lint/ellipsis',
      'syntax/unknown-command',
    ]);
    assert.deepEqual(introduced(analyse(b), b, analyse(a), a), []);
  });
});
