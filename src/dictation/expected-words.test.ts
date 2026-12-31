import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedWords } from './expected-words.ts';

const doc = (body: string) =>
  `\\documentclass{article}\\usepackage{natbib}\n\\begin{document}\n${body}\n\\end{document}\n`;

const BIB = `@book{odum1996, author = {Odum, Howard T. and Mark T. Brown and others}, title = {T}, year = 1996}
@book{erdos, author = {Erd{\\H o}s, Paul}, title = {T}, year = 1950}
@book{other, author = {Unread, Ann}, title = {T}, year = 1950}`;

test('the authors cited come first, then the document’s names and terms', () => {
  const words = expectedWords(
    doc(
      'Evapotranspiration follows the Penman equation \\citep{odum1996, erdos}. Its evapotranspiration, by Penman, is $transpirational$ small.'
    ),
    [BIB]
  );
  assert.deepEqual(words, ['Odum', 'Brown', 'Penman', 'evapotranspiration']);
});

test('at most as many as the engine takes', () => {
  const many = Array.from(
    { length: 60 },
    (_, i) =>
      `heterosced${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}`
  );
  assert.equal(expectedWords(doc(many.join(' ')), []).length, 32);
  assert.deepEqual(expectedWords('', []), []);
});
