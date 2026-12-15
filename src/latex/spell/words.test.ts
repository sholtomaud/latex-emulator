import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../parser/parser.ts';
import { proseWords } from './words.ts';

const words = (src: string) =>
  proseWords(parse(src).root, src).map((w) => {
    assert.equal(src.slice(w.range.start, w.range.end), w.word);
    return w.word;
  });

describe('proseWords', () => {
  test('the words of the prose, with their ranges', () => {
    assert.deepEqual(words("It's a well-known fact.\n\n\\section{Big Idea}"), [
      "It's",
      'well',
      'known',
      'fact',
      'Big',
      'Idea',
    ]);
  });

  test('never commands, keys, math, verbatim, comments or URLs', () => {
    assert.deepEqual(
      words(
        'ok \\frobnicate $xyzzy$ \\label{qqq} \\cite{zzz} \\url{http://qqq} %qqq\n\\verb|qqq| \\begin{verbatim}\nqqq\n\\end{verbatim}'
      ),
      ['ok']
    );
  });

  test('acronyms in capitals, and dotted forms (g.c.d, example.org), are left out', () => {
    assert.deepEqual(words('PNG and EROI via example.org or g.c.d here'), [
      'and',
      'via',
      'or',
      'here',
    ]);
  });

  test('words with digits, single letters and pieces glued to a command are left out', () => {
    // caf\'e: the accent splits the word; neither piece is checked.
    assert.deepEqual(words('x 2nd COVID19 caf\\\'e na\\"ive text'), ['text']);
  });
});
