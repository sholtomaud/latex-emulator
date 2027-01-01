import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { afterMarked, todoComments } from './marked-comments.ts';

const texts = (source: string) =>
  todoComments(source).map((t) => `${t.marker}|${t.text}`);

describe('TODO comments in the LaTeX (#253)', () => {
  test('TODO and FIXME, on their own line or after text', () => {
    const src = [
      'Text. % TODO: cite this',
      '%% FIXME wrong sign',
      '% TODO(ana): check',
      '% todo: lower case with a colon',
      '  %TODO',
    ].join('\n');
    assert.deepEqual(texts(src), [
      'TODO|cite this',
      'FIXME|wrong sign',
      'TODO|check',
      'TODO|lower case with a colon',
      'TODO|',
    ]);
    const [first] = todoComments(src);
    assert.equal(src.slice(first.start, first.end), '% TODO: cite this');
  });

  test('not in text, code, or other comments, nor after the document', () => {
    const src = String.raw`\begin{document}
TODO: this prints, and so does 5\% TODO.
\verb|% TODO: a|
\begin{lstlisting}
% TODO: b
\end{lstlisting}
% todo lists are useful; see TODO
% TODOS
\end{document}
% TODO: c`;
    assert.deepEqual(texts(src), []);
  });
});

describe('the comments that stay with the text above them', () => {
  const rest = (source: string, from: string) =>
    source.slice(afterMarked(source, source.indexOf(from) + from.length));
  test('the end of its line, then marked ones', () => {
    assert.equal(
      rest('End. % why\n\n% TODO: a\n% limit: 50 words\n% ---\nB', 'End.'),
      '\n% ---\nB'
    );
    assert.equal(rest('End.\n% ---\nB', 'End.'), '\n% ---\nB');
    assert.equal(rest('End.', 'End.'), '');
  });
});
