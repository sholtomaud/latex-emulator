import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citations, claimText } from './citing-sentences.ts';

const doc = (body: string) =>
  `\\documentclass{article}\n\\newcommand{\\me}{\\cite{pre}}\n\\begin{document}\n${body}\n\\end{document}\n`;
const found = (body: string) =>
  citations(doc(body)).map((c) => [c.key, c.text]);

test('each citation with the sentence that makes the claim, and where both are', () => {
  const s = doc(
    'Energy flows. Systems grow by it \\citep{odum_1996}. They also decay.'
  );
  const [c, ...rest] = citations(s);
  assert.equal(rest.length, 0);
  assert.equal(c.text, 'Systems grow by it \\citep{odum_1996}.');
  assert.equal(s.slice(c.start, c.end), c.text);
  assert.equal(s.slice(c.keyStart, c.keyEnd), 'odum_1996');
});

test('several works in one sentence are several checks of the same sentence', () => {
  const text = 'Many agree \\cite{a,b}, but not all \\citep[p.~3]{c}.';
  assert.deepEqual(found(text), [
    ['a', text],
    ['b', text],
    ['c', text],
  ]);
});

test('abbreviations, initials, decimals and notes don’t end a sentence', () => {
  for (const text of [
    'As H. T. Odum showed, e.g. Fig. 3 of it, growth is 3.5 fold \\citep[see][pp. 3--4. Also]{a}.',
    'Hall et al. disagree, i.e. they find none \\cite{a}.',
  ])
    assert.deepEqual(found(`First one. ${text} Last one.`), [['a', text]]);
});

test('a citation after the full stop belongs to the sentence before it', () => {
  assert.deepEqual(found('One thing. Plants need light. \\citep{a} More.'), [
    ['a', 'Plants need light. \\citep{a}'],
  ]);
  assert.deepEqual(found('Plants need light.\n\\citep{a}'), [
    ['a', 'Plants need light.\n\\citep{a}'],
  ]);
});

test('a citation that opens a sentence belongs to that sentence', () => {
  const text = '\\citet{a} showed that plants need light.';
  assert.deepEqual(found(`Energy flows. ${text} More.`), [['a', text]]);
});

test('sentences stop at paragraphs, headings, items and environments', () => {
  assert.deepEqual(
    found(
      '\\section{Old}\nPlants need light \\cite{a}\n\n\\begin{itemize}\n\\item Water too \\cite{b}\n\\item Soil\n\\end{itemize}'
    ),
    [
      ['a', 'Plants need light \\cite{a}'],
      ['b', 'Water too \\cite{b}'],
    ]
  );
});

test('comments, \\nocite and the preamble cite nothing', () => {
  assert.deepEqual(found('\\nocite{x}\n% Old. \\cite{y}\nNo claim here.'), []);
  assert.deepEqual(
    found('Plants % a. comment. here\nneed light \\cite{a}.')[0],
    ['a', 'Plants % a. comment. here\nneed light \\cite{a}.']
  );
});

test('without \\begin{document}, the whole text is the body', () => {
  assert.equal(citations('Light helps \\cite{a}.').length, 1);
});

test('the claim as plain words, to search a source with', () => {
  assert.equal(
    claimText(
      'As \\citet[p.~3]{a} \\emph{shows}, 5\\% of~plants % no\nneed $x$ light \\cite{b}.'
    ),
    'As shows, 5% of plants need light.'
  );
});
