import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../latex/parser/parser.ts';
import { characters, countWords, textOf } from './text.ts';

const text = (src: string) => textOf(parse(src).root.children);

describe('textOf', () => {
  test('text as a reader sees it', () => {
    assert.strictEqual(
      text("A \\emph{big} ``idea'' caf\\'e---yes, 5\\% of~it \\LaTeX."),
      'A big “idea” café—yes, 5% of it LaTeX.'
    );
  });
  test('keys, labels, comments and layout commands are not text', () => {
    assert.strictEqual(
      text('See \\cite[p.~2]{odum}\\label{a} now. % note\n\\vspace{2em}'),
      'See now.'
    );
  });
  test('paragraphs and environments are set apart; math keeps its source', () => {
    assert.strictEqual(
      text('One $x+1$.\n\nTwo\\begin{itemize}\\item a \\item b\\end{itemize}'),
      'One x+1.\n\nTwo\n\na b'
    );
  });
  test('verbatim text, links and line breaks', () => {
    assert.strictEqual(
      text('\\verb|a_b| \\url{https://a.org/x_y}\\\\next'),
      'a_b https://a.org/x_y next'
    );
  });
});

describe('counting', () => {
  test('words: hyphenated and accented words are one, punctuation is none', () => {
    const count = (src: string) => countWords(text(src));
    assert.strictEqual(count("A well-known caf\\'e --- it's 3.5 metres."), 6);
    assert.strictEqual(count(''), 0);
  });
  test('characters include single spaces', () => {
    assert.strictEqual(characters(' a  b\n\nc '), 5);
  });
});
