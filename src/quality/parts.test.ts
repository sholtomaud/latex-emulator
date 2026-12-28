import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentParts, isSummary } from './parts.ts';

const P = (word: string) =>
  `The ${word} paragraph says quite enough for a reader to follow it.`;

test('the parts of a paper, what each is for, and their paragraphs', () => {
  const source = `\\documentclass{article}
\\begin{document}
\\maketitle
\\begin{abstract}
${P('abstract')}
\\end{abstract}

\\section{Introduction}
${P('first')}

${P('second')}

\\section{Empty}
Short.

\\section{Results}
${P('results')}

\\section{Discussion and conclusions}
${P('last')}

\\begin{thebibliography}{9}
\\bibitem{a} ${P('reference')}
\\end{thebibliography}
\\end{document}`;
  const parts = documentParts(source);
  assert.deepEqual(
    parts.map((p) => [p.title, p.role, p.paragraphs.length]),
    [
      ['Abstract', 'abstract', 1],
      ['Introduction', 'introduction', 2],
      ['Results', 'body', 1],
      ['Discussion and conclusions', 'conclusion', 1],
    ]
  );
  assert.deepEqual(parts.map(isSummary), [true, false, false, true]);
});

test('an abstract under a heading, and a text without headings', () => {
  const [summary] = documentParts(
    `\\section*{Summary}\n${P('one')}\n\n\\section{Method}\n${P('two')}`
  );
  assert.equal(summary.role, 'abstract');
  assert.deepEqual(
    documentParts(P('only')).map((p) => p.title),
    ['Document']
  );
});
