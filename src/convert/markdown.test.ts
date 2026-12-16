import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownToLatex, looksLikeMarkdown } from './markdown.ts';

describe('markdownToLatex', () => {
  test('headings by level, the highest present becoming \\section', () => {
    assert.equal(
      markdownToLatex('### Results\n\nText.\n\n#### Detail\n\nMore.'),
      '\\section{Results}\n\nText.\n\n\\subsection{Detail}\n\nMore.'
    );
  });

  test('bold, italic, code and links', () => {
    assert.equal(
      markdownToLatex(
        'A **bold** and *italic* and _also_ word, `x_1`, [site](https://a.org/b_c).'
      ),
      'A \\textbf{bold} and \\emph{italic} and \\emph{also} word, \\texttt{x\\_1}, site (\\url{https://a.org/b_c}).'
    );
  });

  test('one-letter emphasis', () => {
    assert.equal(
      markdownToLatex('**x** *y* _z_'),
      '\\textbf{x} \\emph{y} \\emph{z}'
    );
  });

  test('snake_case is not emphasis', () => {
    assert.equal(markdownToLatex('my_var_name'), 'my\\_var\\_name');
  });

  test('special characters are escaped; quotes and dashes become LaTeX’s', () => {
    assert.equal(
      markdownToLatex('50% of A&B cost #1 ~ "x" — and… ok'),
      "50\\% of A\\&B cost \\#1 \\textasciitilde{} ``x'' --- and\\ldots{} ok"
    );
  });

  test('maths is kept as it is', () => {
    assert.equal(
      markdownToLatex('Let \\(x^2\\) and $y_1$ cost $5 or $10.'),
      'Let \\(x^2\\) and $y_1$ cost \\$5 or \\$10.'
    );
    assert.equal(markdownToLatex('$$\nE = mc^2\n$$'), '\\[\nE = mc^2\n\\]');
    assert.equal(markdownToLatex('\\[\na_1\n\\]'), '\\[\na_1\n\\]');
  });

  test('bullet and numbered lists, nested by indentation', () => {
    assert.equal(
      markdownToLatex('- one\n- two\n  1. a\n  2. b\n- three'),
      [
        '\\begin{itemize}',
        '  \\item one',
        '  \\item two',
        '  \\begin{enumerate}',
        '    \\item a',
        '    \\item b',
        '  \\end{enumerate}',
        '  \\item three',
        '\\end{itemize}',
      ].join('\n')
    );
  });

  test('fenced code becomes verbatim, untouched', () => {
    assert.equal(
      markdownToLatex('```python\nx = a_b % 2\n```'),
      '\\begin{verbatim}\nx = a_b % 2\n\\end{verbatim}'
    );
  });

  test('block quotes and tables', () => {
    assert.equal(
      markdownToLatex('> Quoted *text*.'),
      '\\begin{quote}\nQuoted \\emph{text}.\n\\end{quote}'
    );
    assert.equal(
      markdownToLatex('| A | B |\n|:--|--:|\n| 1 | x_2 |'),
      [
        '\\begin{tabular}{lr}',
        '\\hline',
        'A & B \\\\',
        '\\hline',
        '1 & x\\_2 \\\\',
        '\\hline',
        '\\end{tabular}',
      ].join('\n')
    );
  });

  test('a horizontal rule is dropped', () => {
    assert.equal(markdownToLatex('a\n\n---\n\nb'), 'a\n\nb');
  });
});

describe('looksLikeMarkdown', () => {
  test('Markdown and chatbot answers', () => {
    for (const s of [
      '# Title\n\nText',
      'Some **bold** text',
      '```\ncode\n```',
      '- one\n- two',
      '1. a\n2. b',
      'See [x](https://x.org)',
      '| a | b |\n|---|---|',
      '### Answer\nUse \\(x^2\\).',
    ])
      assert.equal(looksLikeMarkdown(s), true, s);
  });

  test('plain text and LaTeX are left alone', () => {
    for (const s of [
      'just a sentence.',
      '- one item only',
      '\\section{Intro}\nText with **stars**',
      '\\begin{itemize}\n\\item a\n\\end{itemize}',
      '$x^2$ and *',
    ])
      assert.equal(looksLikeMarkdown(s), false, s);
  });
});
