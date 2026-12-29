import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const render = (body: string, options = '', preamble = '', cls = 'report') =>
  renderDocument(
    `\\documentclass[${options}]{${cls}}\\title{T}\\author{A}\\date{D}${preamble}\\begin{document}${body}\\end{document}`
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const PAGE = '<div class="pagebreak"></div>';
const numbers = (out: string, cls: string) =>
  [
    ...out.matchAll(
      new RegExp(`<span class="${cls}">\\(?([^<)]*?):? ?\\)?<`, 'g')
    ),
  ].map((m) => m[1]);

describe('report (ADR 0074)', () => {
  test('a chapter starts a page, and its parts are numbered in it', () => {
    const r = render(
      '\\chapter{One}\\section{A}\\subsection{B}\\subsubsection{C}\\chapter*{Two}'
    );
    assert.deepStrictEqual(r.diagnostics, []);
    assert.strictEqual(
      serialize(r.tree),
      `<article class="latex-document report"><h2 class="chapter"><span class="chapter-number">Chapter 1</span>One</h2><h3 class="section"><span class="secnum">1.1</span>A</h3><h4 class="subsection"><span class="secnum">1.1.1</span>B</h4><h5 class="subsubsection">C</h5>${PAGE}<h2 class="chapter">Two</h2></article>`
    );
  });
  test('equations, floats and footnotes count within the chapter', () => {
    const eq = '\\begin{equation}x\\end{equation}';
    const fig = '\\begin{figure}\\caption{F}\\label{f}\\end{figure}';
    const out = html(
      `${eq}\\chapter{A}${eq}${eq}${fig}x\\footnote{n}\\chapter{B}${eq}${fig}y\\footnote{m}\\ref{f}`
    );
    assert.deepStrictEqual(numbers(out, 'eqno'), ['1', '1.1', '1.2', '2.1']);
    assert.deepStrictEqual(numbers(out, 'caption-label'), [
      'Figure\u00a01.1',
      'Figure\u00a02.1',
    ]);
    assert.strictEqual(
      out.match(/<sup class="footnote-mark">1<\/sup>/g)?.length,
      4
    );
  });
  test('\\appendix gives the chapters letters', () => {
    const out = html(
      '\\chapter{A}\\appendix\\chapter{B}\\section{C}\\label{c}\\ref{c}'
    );
    assert.match(out, /Appendix A<\/span>B/);
    assert.match(out, /<span class="secnum">A\.1<\/span>/);
    assert.match(out, />A\.1<\/p>|A\.1<\/a>/);
  });
  test('the title and the abstract each have a page', () => {
    const out = html('\\maketitle\\begin{abstract}Z\\end{abstract}');
    assert.match(
      out,
      new RegExp(
        `<header class="maketitle titlepage">.*</header>${PAGE}${PAGE}<div class="abstract titlepage">.*</div></div>${PAGE}</article>`
      )
    );
    assert.doesNotMatch(
      html('\\maketitle\\begin{abstract}Z\\end{abstract}', 'notitlepage'),
      /titlepage|pagebreak/
    );
    assert.match(html('\\maketitle', 'titlepage', '', 'article'), /titlepage/);
    assert.match(
      html('\\begin{titlepage}Own\\end{titlepage}'),
      /<div class="titlepage"><p>Own<\/p><\/div>/
    );
  });
  test('contents, lists of floats and the bibliography are chapters', () => {
    const table = '\\begin{table}\\caption{Tb}\\end{table}';
    const out = html(
      `\\tableofcontents\\listoftables\\listoffigures\\chapter{A}\\section{S}${table}${table}\\chapter{B}${table}\\begin{thebibliography}{9}\\bibitem{k}K\\end{thebibliography}`
    );
    assert.match(
      out,
      /<h2 class="chapter">Contents<\/h2><div class="toc"><p class="toc-section"><span class="toc-num">1<\/span>A<span class="toc-page">/
    );
    assert.match(out, /<p class="toc-subsection"><span class="toc-num">1\.1</);
    assert.match(out, /<h2 class="chapter">List of Tables<\/h2>/);
    assert.match(
      out,
      /<h2 class="chapter">List of Figures<\/h2><div class="toc"><\/div>/
    );
    assert.strictEqual(
      out.match(/toc-subsection toc-chapter-gap"><span class="toc-num">2\.1/g)
        ?.length,
      1
    );
    assert.match(out, /<h2 class="chapter">Bibliography<\/h2>/);
  });
});

describe('the same commands in article', () => {
  test('\\chapter is an error', () => {
    assert.deepStrictEqual(
      render('\\chapter{A}', '', '', 'article').diagnostics.map((d) => d.code),
      ['syntax/no-chapters']
    );
  });
  test('\\chapter is a section, and \\appendix gives sections letters', () => {
    const out = html(
      '\\chapter{A}\\appendix\\section{B}\\subsection{C}\\listoffigures',
      '',
      '',
      'article'
    );
    assert.deepStrictEqual(numbers(out, 'secnum'), ['1', 'A', 'A.1']);
    assert.match(out, /<h2 class="section">List of Figures/);
  });
  test('\\numberwithin counts equations in sections', () => {
    const eq = '\\begin{equation}x\\end{equation}';
    const out = html(
      `${eq}\\section{A}${eq}${eq}\\section{B}\\subsection{C}${eq}`,
      '',
      '\\usepackage{amsmath}\\numberwithin{equation}{section}\\numberwithin{x}{y}',
      'article'
    );
    assert.deepStrictEqual(numbers(out, 'eqno'), ['1', '1.1', '1.2', '2.1']);
  });
});
