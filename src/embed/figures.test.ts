import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { figureInsertion, figureLatex, figureReference } from './figures.ts';
import type { HostFigure } from './api.ts';

const levels: HostFigure = {
  name: 'figures/run-1-levels.svg',
  caption: 'Levels in 50% of runs',
};
const LEVELS = String.raw`\begin{figure}[ht]
  \centering
  \includegraphics[width=\linewidth]{figures/run-1-levels}
  \caption{Levels in 50\% of runs}
  \label{fig:run-1-levels}
\end{figure}`;

/** Insert at `|`; the result has `|` where the cursor ends up. */
function insert(marked: string, figure = levels) {
  const offset = marked.indexOf('|');
  const source = marked.replace('|', '');
  const { edits, caret } = figureInsertion(source, offset, figure);
  let out = source;
  for (const e of [...edits].sort((a, b) => b.range.start - a.range.start))
    out = out.slice(0, e.range.start) + e.text + out.slice(e.range.end);
  return out.slice(0, caret) + '|' + out.slice(caret);
}
const doc = (body: string, preamble = '\\usepackage{graphicx}\n') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;

describe('figureReference', () => {
  test('drops the extension, so pdflatex takes the PDF or PNG', () => {
    assert.equal(figureReference('a/b.svg'), 'a/b');
    assert.equal(figureReference('b.png'), 'b');
    assert.equal(figureReference('b.PDF'), 'b');
  });

  test('keeps it where the rest would read as an extension', () => {
    assert.equal(figureReference('v1.2.png'), 'v1.2.png');
    // A project has v1.2.png for it.
    assert.equal(figureReference('v1.2.svg'), 'v1.2.png');
  });

  test('refuses a name LaTeX would misread', () => {
    for (const name of ['a{b.svg', 'a%b.png', '../x.png', '/x.png', '', 'a\\b'])
      assert.throws(() => figureReference(name), /can’t be a figure’s name/);
  });
});

describe('figureLatex', () => {
  test('a standard float; the title stands in for a caption', () => {
    assert.equal(figureLatex(levels), LEVELS);
    assert.equal(
      figureLatex({
        name: 'd.svg',
        title: 'The model',
        width: '0.5\\textwidth',
        label: 'fig:model',
      }),
      String.raw`\begin{figure}[ht]
  \centering
  \includegraphics[width=0.5\textwidth]{d}
  \caption{The model}
  \label{fig:model}
\end{figure}`
    );
  });

  test('no caption: no label either, as there is no number to refer to', () => {
    assert.doesNotMatch(figureLatex({ name: 'd.svg' }), /caption|label/);
  });

  test('a label already used gets a number', () => {
    assert.match(
      figureLatex(levels, new Set(['fig:run-1-levels', 'fig:run-1-levels-2'])),
      /\\label\{fig:run-1-levels-3\}/
    );
  });
});

describe('figureInsertion', () => {
  test('on an empty line, in place', () => {
    assert.equal(insert(doc('One.\n|\nTwo.')), doc(`One.\n${LEVELS}|\nTwo.`));
  });

  test('inside a line: after it', () => {
    assert.equal(insert(doc('On|e.\nTwo.')), doc(`One.\n${LEVELS}|\nTwo.`));
  });

  test('inside another float, list or argument: after it', () => {
    const list = '\\begin{itemize}\n\\item a|\n\\end{itemize}';
    assert.equal(
      insert(doc(`${list}\nTwo.`)),
      doc(`${list.replace('|', '')}\n${LEVELS}|\nTwo.`)
    );
    assert.equal(
      insert(doc('\\section{He|re} \\emph{x\ny} z')),
      doc(`\\section{Here} \\emph{x\ny} z\n${LEVELS}|`)
    );
  });

  test('outside the document’s body: at its end', () => {
    const body = 'One.';
    const want = doc(`${body}\n${LEVELS}|`);
    assert.equal(insert('|' + doc(body)), want);
    assert.equal(insert(doc(body) + '|'), want);
  });

  test('graphicx is loaded if it isn’t', () => {
    assert.equal(
      insert(doc('|', '')),
      `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n${LEVELS}|\n\\end{document}\n`
    );
  });

  test('a label the document has is not repeated', () => {
    assert.match(
      insert(doc('\\label{fig:run-1-levels}\n|')),
      /\\label\{fig:run-1-levels-2\}/
    );
  });

  test('a fragment with no document environment', () => {
    assert.equal(insert('Text|'), `Text\n${LEVELS}|`);
    assert.equal(insert('|'), `${LEVELS}|`);
  });

  test('a document still being typed, with no \\end{document}', () => {
    assert.equal(
      insert(
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nHi|'
      ),
      `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nHi\n${LEVELS}|`
    );
  });
});
