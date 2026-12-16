import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { findQuote, occurrencesBefore } from './quote-anchor.ts';

/**
 * A reviewer selects text in the rendered document; the author's app finds
 * the same words in the LaTeX source (ADR 0031).
 */

const src = String.raw`\documentclass{article}
\title{On Energy}
\begin{document}
\maketitle
\section{Intro}\label{sec:intro}
Energy flows \emph{through} ecosystems, as Odum~\cite{odum1994} showed.
The na\"ive view: 50\% is lost. Energy flows again here.
See Section~\ref{sec:intro} for $x^2 + \alpha$.
% Energy flows in a comment
\end{document}`;

const covered = (quote: string, occurrence = 0) => {
  const r = findQuote(src, quote, occurrence);
  return r && src.slice(r.start, r.end);
};

describe('findQuote', () => {
  test('words with formatting in between', () => {
    assert.equal(
      covered('flows through ecosystems'),
      'flows \\emph{through} ecosystems'
    );
  });

  test('accents, escapes and punctuation are matched loosely', () => {
    assert.equal(covered('naïve view: 50% is'), 'na\\"ive view: 50\\% is');
  });

  test('the n-th occurrence, never one inside a comment', () => {
    assert.equal(
      findQuote(src, 'Energy flows', 1)!.start,
      src.indexOf('Energy flows again')
    );
    assert.equal(findQuote(src, 'Energy flows', 2), null);
  });

  test('citation and reference keys are not text', () => {
    // Rendered: "as Odum [1] showed."
    assert.equal(
      covered('as Odum [1] showed'),
      'as Odum~\\cite{odum1994} showed'
    );
  });

  test('generated numbers: matched without the digits', () => {
    // Rendered: "See Section 1 for x2 + α."
    assert.equal(
      covered('See Section 1 for x2'),
      'See Section~\\ref{sec:intro} for $x'
    );
  });

  test('the title, from the preamble', () => {
    assert.equal(covered('On Energy'), 'On Energy');
  });

  test('nothing to match', () => {
    assert.equal(findQuote(src, 'not in the text at all', 0), null);
    assert.equal(findQuote(src, '!!!', 0), null);
  });
});

describe('occurrencesBefore', () => {
  test('counts earlier copies of the quote in the rendered text', () => {
    assert.equal(
      occurrencesBefore('Energy flows, energy  flows.', 'energy flows'),
      2
    );
    assert.equal(occurrencesBefore('nothing', 'energy'), 0);
  });
});
