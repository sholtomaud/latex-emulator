import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { documentStats } from './document-stats.ts';

const doc = (body: string, preamble = '') =>
  `\\documentclass{article}\n\\title{Not counted}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;

describe('documentStats (#230)', () => {
  test('words are the text’s: not the preamble, commands, keys or comments', () => {
    assert.equal(
      documentStats(
        doc(
          'A \\emph{well-known} idea \\citep[see][p.~2]{odum}. % four not five\n\\label{sec:x}'
        )
      ).words,
      3
    );
    assert.equal(documentStats('').words, 0);
    // A selection has no preamble, and may cut a command in half.
    assert.equal(documentStats('two words} \\emph{and more').words, 4);
  });

  test('headings by level, starred ones and those in environments too', () => {
    const { chapters, sections, subsections } = documentStats(
      doc(
        '\\section{A}\\subsection{B}\\subsubsection{C}\\section*{D}\\begin{credits}\\subsection{E}\\end{credits}'
      )
    );
    assert.deepEqual([chapters, sections, subsections], [0, 2, 3]);
    assert.equal(documentStats(doc('\\chapter{A}')).chapters, 1);
  });

  test('floats, starred ones too; a bare tabular is not a table', () => {
    const { figures, tables } = documentStats(
      doc(
        '\\begin{figure}x\\end{figure}\\begin{figure*}x\\end{figure*}\\begin{table}\\begin{tabular}{l}a\\end{tabular}\\end{table}\\begin{tabular}{l}a\\end{tabular}'
      )
    );
    assert.deepEqual([figures, tables], [2, 1]);
  });

  test('displayed equations, each once; formulas in the text are not', () => {
    assert.equal(
      documentStats(
        doc(
          '$a$ \\(b\\) \\begin{math}c\\end{math} \\[d\\] $$e$$ \\begin{equation}\\begin{aligned}f\\end{aligned}\\end{equation} \\begin{align*}g\\end{align*}'
        )
      ).equations,
      4
    );
  });

  test('the word goal comes with the counts (#240)', () => {
    assert.deepEqual(documentStats(doc('% goal: 50 words\nText')).goal, {
      words: 50,
      kind: 'goal',
    });
  });

  test('headings, and which have nothing under them', () => {
    const src = doc(
      '\\section{One}\\label{s}% later\n\\section*{Two}\\subsection{In}Text.\\subsection{Out}\n\\section{Last}\n\\bibliographystyle{plain}\\bibliography{refs}'
    );
    const { headings } = documentStats(src);
    assert.deepEqual(
      headings.map((h) => [h.title, h.empty]),
      [
        ['One', true],
        ['Two', false],
        ['In', false],
        ['Out', true],
        ['Last', true],
      ]
    );
    const { start, end } = headings[0].range;
    assert.equal(src.slice(start, end), '\\section{One}');
  });

  test('works cited, each once; \\nocite is not a citation', () => {
    assert.equal(
      documentStats(
        doc('\\cite{a, b} \\footnote{\\citet{b}} \\citep{c}\\nocite{*}\\cite{}')
      ).citations,
      3
    );
  });
});
