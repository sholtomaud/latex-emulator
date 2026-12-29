import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floatFindings } from './floats.ts';

const doc = (body: string) => `\\begin{document}\n${body}\n\\end{document}`;
const float = (kind: string, inside: string) =>
  `\\begin{${kind}}\n${inside}\n\\end{${kind}}`;

test('figures and tables without a caption, or that the text never refers to', () => {
  const source = doc(
    [
      'See \\ref{fig:a} and \\cref{tab:x,tab:y}.',
      float('figure', '\\caption{A}\\label{fig:a}'),
      float('figure', '\\includegraphics{b}'),
      float('figure*', '\\caption{B}\\label{fig:b}'),
      float('table', '\\caption{Y}\\label{tab:y}'),
      float('table', '\\caption{No label}'),
    ].join('\n\n')
  );
  const found = floatFindings(source);
  assert.deepEqual(
    found.map((f) => [f.message, source.slice(f.range.start, f.range.end)]),
    [
      ['A figure has no caption.', '\\begin{figure}'],
      ['The text never refers to figure 2.', '\\begin{figure*}'],
      ['The text never refers to table 2.', '\\begin{table}'],
    ]
  );
});

test('nothing to say about a document without floats', () => {
  assert.deepEqual(floatFindings(doc('Only text.')), []);
});
