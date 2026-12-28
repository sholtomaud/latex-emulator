import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { topicOf, topicQueries } from './topic.ts';

const SOURCE = `\\documentclass{article}
\\title{Light and \\emph{Plant} Growth}
\\author{Ann Lee \\and Bo Kim\\thanks{MIT}}
\\begin{document}
\\maketitle
\\begin{abstract}
We grow plants in light $x^2$. Growth rises with light~\\citep{a}.
\\end{abstract}
\\section{Introduction}
Many study rocks. We show that light doubles growth. % secret note
This is filler.

\\subsection{Methods used}
Our results demonstrate that shade halves it.
\\end{document}`;

describe('topicOf', () => {
  test('the title, abstract, headings, and the sentences that claim something', () => {
    assert.deepEqual(topicOf(SOURCE), {
      title: 'Light and Plant Growth',
      authors: ['Ann Lee', 'Bo Kim'],
      abstract: 'We grow plants in light. Growth rises with light.',
      headings: ['Introduction', 'Methods used'],
      claims: [
        'We show that light doubles growth.',
        'Our results demonstrate that shade halves it.',
      ],
      replication: false,
    });
  });
  test('a document that says it repeats a study', () => {
    assert.equal(
      topicOf(SOURCE.replace('Light and', 'A Replication: Light and'))
        .replication,
      true
    );
    assert.equal(
      topicOf(SOURCE.replace('We grow', 'DNA replication. We grow'))
        .replication,
      false
    );
  });
  test('an empty document has no topic', () => {
    assert.deepEqual(topicQueries(topicOf('')), []);
  });
});

describe('topicQueries', () => {
  test('the title’s words, then the abstract’s commonest; short, no sentences', () => {
    assert.deepEqual(topicQueries(topicOf(SOURCE)), [
      'Light Plant Growth',
      'light grow plants growth rises',
    ]);
  });
  test('an untitled draft is searched for by its claims', () => {
    const q = topicQueries(
      topicOf(
        '\\begin{document}We show that light doubles growth.\\end{document}'
      )
    );
    assert.deepEqual(q, ['light doubles growth']);
  });
});
