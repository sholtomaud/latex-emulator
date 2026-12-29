import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { frontMatter, outline } from './outline.ts';
import { textOf } from './text.ts';

const doc = (body: string, preamble = '') =>
  `\\documentclass{article}${preamble}\\begin{document}${body}\\end{document}`;

describe('outline', () => {
  test('sections in order, each with its own text and what is under it', () => {
    const { before, sections } = outline(
      doc(
        'Intro.\\section{One}a b\\subsection{Sub}c\\section*{Two \\emph{x}}d\\paragraph{Funding.}e'
      )
    );
    assert.strictEqual(textOf(before), 'Intro.');
    assert.deepStrictEqual(
      sections.map((s) => [s.level, s.title, textOf(s.nodes)]),
      [
        [1, 'One', 'a b\n\nSub\n\nc'],
        [2, 'Sub', 'c'],
        [1, 'Two x', 'd\n\nFunding.\n\ne'],
        [4, 'Funding', 'e'],
      ]
    );
  });

  test('\\bibliography ends a section and \\appendix marks what follows', () => {
    const { sections } = outline(
      doc(
        '\\section{A}a\\bibliography{refs}\\appendix\\section{Proofs}p\\subsection{Q}'
      )
    );
    assert.deepStrictEqual(
      sections.map((s) => [s.title, s.appendix, textOf(s.nodes)]),
      [
        ['A', false, 'a'],
        ['References', false, ''],
        ['Proofs', true, 'p\n\nQ'],
        ['Q', true, ''],
      ]
    );
  });
});

describe('frontMatter', () => {
  test('article: title, authors, abstract and a line of keywords', () => {
    const f = frontMatter(
      doc(
        '\\maketitle\\begin{abstract}Short one.\\end{abstract}\n\n\\textbf{Keywords:} energy, emergy; systems\n\nText.',
        '\\title{A \\emph{Fine} Paper}\\author{Ada Lovelace\\thanks{Funded.} \\and Alan Turing}'
      )
    );
    assert.strictEqual(f.title, 'A Fine Paper');
    assert.deepStrictEqual(f.authors, ['Ada Lovelace', 'Alan Turing']);
    assert.strictEqual(f.abstract?.text, 'Short one.');
    assert.deepStrictEqual(f.keywords, ['energy', 'emergy', 'systems']);
    assert.strictEqual(f.highlights, null);
  });

  test('elsarticle: \\author per author, keyword and highlights', () => {
    const f = frontMatter(
      doc(
        '\\begin{frontmatter}\\title{T}\\author[a]{Ada Lovelace\\corref{c}}\\author{Bo Li}\\journal{Energy}\\begin{abstract}Abs\\end{abstract}\\begin{keyword}one \\sep two\\end{keyword}\\begin{highlights}\\item First. \\item Second.\\end{highlights}\\end{frontmatter}'
      )
    );
    assert.deepStrictEqual(f.authors, ['Ada Lovelace', 'Bo Li']);
    assert.deepStrictEqual(f.keywords, ['one', 'two']);
    assert.deepStrictEqual(f.highlights, ['First.', 'Second.']);
    assert.strictEqual(f.journal, 'Energy');
  });

  test('llncs: names without marks, and keywords from the abstract', () => {
    const f = frontMatter(
      '\\begin{document}\\title{T}\\author{Ada\\inst{1}\\orcidID{0-1} \\and Bo\\inst{2}}\\begin{abstract}Short.\\keywords{a \\and b}\\end{abstract}\\end{document}'
    );
    assert.deepStrictEqual(f.authors, ['Ada', 'Bo']);
    assert.strictEqual(f.abstract!.text, 'Short.');
    assert.deepStrictEqual(f.keywords, ['a', 'b']);
  });
  test('highlights as a list in a section of their own', () => {
    const f = frontMatter(
      doc(
        '\\section*{Highlights}\\begin{itemize}\\item One \\item Two\\end{itemize}'
      )
    );
    assert.deepStrictEqual(f.highlights, ['One', 'Two']);
  });

  test('an author block with an address under each name keeps the name', () => {
    const f = frontMatter(
      doc('\\maketitle', '\\author{Ada Lovelace\\\\ London \\and Bo Li, Oslo}')
    );
    assert.deepStrictEqual(f.authors, ['Ada Lovelace', 'Bo Li']);
  });

  test('a document with none of it', () => {
    assert.deepStrictEqual(frontMatter('Just text.'), {
      title: '',
      titleRange: undefined,
      authors: [],
      authorRanges: [],
      abstract: null,
      keywords: null,
      highlights: null,
      journal: '',
    });
  });
});
