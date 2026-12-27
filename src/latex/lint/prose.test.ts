import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../parser/parser.ts';
import { proseRuns } from './prose.ts';

const texts = (src: string) =>
  proseRuns(parse(src).root)
    .map((run) =>
      run
        .filter((n) => n.kind === 'text')
        .map((n) => src.slice(n.range.start, n.range.end))
        .join('|')
    )
    .filter(Boolean);

describe('proseRuns', () => {
  test('text in paragraphs and in arguments that are text', () => {
    assert.deepEqual(texts('One two.\n\n\\section{A head} \\emph{in}'), [
      'One|two.',
      'A|head',
      'in',
    ]);
  });

  test('skips math, verbatim, comments, keys, labels and URLs', () => {
    assert.deepEqual(
      texts(
        'a $1-2$ \\[x\\] \\verb|1-2| %1-2\n\\label{1-2}\\cite{k-1}\\url{a...b} b\n\\begin{verbatim}\n1-2\n\\end{verbatim}\n\\begin{equation}1-2\\end{equation}'
      ),
      ['a|b']
    );
  });

  test('skips package, file and length arguments, and environment arguments', () => {
    assert.deepEqual(
      texts(
        '\\usepackage[a-b]{x-y}\\includegraphics[width=1-2]{fig-1}\\vspace{1-2pt}\\begin{tabular}{l-r}cell\\end{tabular}'
      ),
      ['cell']
    );
  });

  test('\\multicolumn’s text is prose, its count and column spec are not', () => {
    assert.deepEqual(texts('\\multicolumn{2}{c}{Total cost}'), ['Total|cost']);
  });

  test('a \\cmidrule’s trim and range are not prose', () => {
    assert.deepEqual(
      texts(
        '\\begin{tabular}{l}a\\\\\\cmidrule(lr){2-3}\\cmidrule{1-2}b (r) {c}\\end{tabular}'
      ),
      ['c', 'a|b|(r)']
    );
  });

  test('a run ends at a paragraph break; a command’s text arguments are runs of their own', () => {
    assert.deepEqual(texts('a\n\nb \\textbf{c} d'), ['a', 'c', 'b|d']);
  });
});
