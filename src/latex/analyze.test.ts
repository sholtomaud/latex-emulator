import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from './analyze.ts';
import { HunspellDictionary } from './spell/hunspell.ts';

describe('analyze', () => {
  test('lint findings for the source', () => {
    const src = 'See Figure \\ref{a}.';
    const { diagnostics } = analyze(src);
    assert.deepEqual(
      diagnostics.map((d) => d.code),
      ['lint/tie-before-ref']
    );
  });

  test('the parser’s and the document structure’s diagnostics come first, then lint', () => {
    const src =
      '\\documentclass{article}\\begin{document}\\begin{center} \\frobnicate{x} a...';
    const { diagnostics } = analyze(src);
    const codes = diagnostics.map((d) => d.code);
    assert.ok(codes.includes('syntax/unknown-command'));
    assert.ok(codes.includes('syntax/unclosed-environment'));
    assert.equal(codes.at(-1), 'lint/ellipsis');
    // The same parse and structure findings the preview's render reports.
    assert.ok(diagnostics.filter((d) => d.source === 'syntax').length >= 2);
  });

  test('broken input still gets an analysis, never a throw', () => {
    assert.doesNotThrow(() => analyze('\\begin{center} {unclosed "x" 1-2'));
    assert.deepEqual(
      analyze('\\begin{center} {unclosed "x" 1-2').diagnostics.map(
        (d) => d.code
      ),
      [
        'syntax/unclosed-group',
        'syntax/unclosed-environment',
        'lint/straight-quote',
        'lint/straight-quote',
        'lint/number-range-dash',
      ]
    );
  });

  test('with a dictionary, spelling too', () => {
    const dictionary = new HunspellDictionary('', '2\nsee\nfigure');
    const { diagnostics } = analyze('See Figure \\ref{a} bleh.', {
      dictionary,
    });
    assert.deepEqual(
      diagnostics.map((d) => d.code),
      ['lint/tie-before-ref', 'spell/unknown-word']
    );
  });
});
