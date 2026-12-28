import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser/parser.ts';
import { documentSections } from './sections.ts';

const sections = (src: string) =>
  documentSections(parse(src).root, src).map((s) => [
    s.title,
    src.slice(s.range.start, s.range.end),
  ]);

describe('documentSections', () => {
  test('cuts the source at its sections; the rest is front matter', () => {
    const front =
      '\\documentclass{article}\n\\begin{document}\n\\begin{abstract}A.\\end{abstract}\n';
    const one =
      '\\section{On \\emph{light}  and $x$}\nText.\n\\subsection{In}\n';
    const two = '\\section*{}\nMore.\n\\end{document}\n';
    assert.deepEqual(sections(front + one + two), [
      ['Front matter', front],
      ['On light and', one],
      ['Untitled section', two],
    ]);
  });

  test('chapters, where there are any', () => {
    assert.deepEqual(
      sections('\\chapter{One}\\section{a}\\chapter{Two}\\section{b}').map(
        ([title]) => title
      ),
      ['Front matter', 'One', 'Two']
    );
  });

  test('a document without headings is one part', () => {
    assert.deepEqual(sections('Just text.'), [['Document', 'Just text.']]);
  });
});
