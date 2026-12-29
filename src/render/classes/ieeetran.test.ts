import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const render = (body: string, options = 'journal', preamble = '') =>
  renderDocument(
    `\\documentclass[${options}]{IEEEtran}${preamble}\\begin{document}${body}\\end{document}`
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const has = (out: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(out.includes(p), `${p}\nin ${out}`);
};

describe('IEEEtran', () => {
  test('the fixtures have nothing the emulator doesn’t know', () => {
    for (const name of ['journal', 'conference'])
      assert.deepStrictEqual(
        renderDocument(readFileSync(`fixtures/ieee-${name}/input.tex`, 'utf8'))
          .diagnostics,
        []
      );
  });
  test('a journal’s title page: a line of authors, \\thanks at the end', () => {
    const out = html(
      '\\title{T\\thanks{Paid by X.}}\\author{Ada\\thanks{With Y.} \\and Bo,~\\IEEEmembership{Fellow}}\\maketitle'
    );
    has(
      out,
      '<div class="fm-line ieee-title">T</div>',
      '<div class="fm-line ieee-authors">Ada',
      '<span class="it">Fellow</span>',
      '<section class="footnotes"><p class="thanks">Paid by X.</p><p class="thanks">With Y.</p></section>'
    );
    has(html('\\maketitle'), 'class="fm-line ieee-title"></div>');
  });
  test('a conference’s: the authors in columns, with marks', () => {
    has(
      html(
        '\\title{T}\\author{\\IEEEauthorblockN{A\\IEEEauthorrefmark{2}}\\IEEEauthorblockA{X} \\and \\IEEEauthorblockN{B\\IEEEauthorrefmark{10}}}\\maketitle',
        'conference'
      ),
      '<div class="ieee-columns"><div class="author"><p class="ieee-name">A<sup>†</sup></p><p class="ieee-affiliation">X</p></div><div class="author"><p class="ieee-name">B<sup>10</sup></p></div></div>'
    );
  });
  test('the running heads', () => {
    const heads = (options: string) =>
      (render('Hi.', options, '\\markboth{Left}{Right}').pageText ?? []).map(
        ({ on, slot, text, folio }) => [on, slot, folio ? '#' : text]
      );
    assert.deepStrictEqual(heads('conference'), []);
    assert.deepStrictEqual(heads('journal'), [
      ['first', 'top-left', 'LEFT'],
      ['first', 'top-right', '#'],
      ['all', 'top-left', 'LEFT'],
      ['all', 'top-right', '#'],
    ]);
    assert.deepStrictEqual(heads('twoside').slice(2), [
      ['right', 'top-left', 'RIGHT'],
      ['right', 'top-right', '#'],
      ['left', 'top-left', '#'],
      ['left', 'top-right', 'LEFT'],
    ]);
  });
  test('the abstract, index terms, first letter and a biography', () => {
    has(
      html(
        '\\begin{abstract}We.\\end{abstract}\\begin{IEEEkeywords}a, b.\\end{IEEEkeywords}\\IEEEPARstart{T}{he} rest.\\begin{IEEEbiographynophoto}{Ada}was.\\end{IEEEbiographynophoto}'
      ),
      '<div class="abstract"><p><span class="abstract-label"><span class="it">Abstract</span>—</span>We.</p></div>',
      '<div class="abstract keywords"><p><span class="abstract-label"><span class="it">Index Terms</span>—</span>a, b.</p></div>',
      '<span class="dropcap">T</span><span class="uppercase">he</span> rest.',
      '<div class="biography"><p class="noindent"><span class="bf">Ada </span>was.</p></div>'
    );
  });
  test('headings below the subsection run in, numbered; \\ref has it all', () => {
    has(
      html(
        '\\section{A}\\subsection{B}\\subsubsection{C}\\paragraph{D}\\label{d}X.\\subsubsection*{E}Y.\\ref{d}'
      ),
      '<h2 class="section"><span class="secnum">I.</span>A</h2>',
      '<h3 class="subsection"><span class="secnum">A.</span>B</h3>',
      '<span class="runin-heading subsubsection"><span class="secnum">1)</span>C:</span>',
      '<span class="runin-heading paragraph"><span class="secnum">a)</span>D:</span>',
      '<span class="runin-heading subsubsection">E:</span>',
      'I-A1a'
    );
  });
  test('one appendix, or several', () => {
    has(html('\\appendix[The Meter]X'), '>Appendix<br>The Meter</h2>');
    has(html('\\appendix X'), '>Appendix</h2>');
    has(
      html('\\appendices\\section{One}\\label{a}\\section{}X\\ref{a}'),
      '>Appendix A<br>One</h2>',
      '>Appendix B</h2>'
    );
  });
  test('tables are roman, theorems count within the section in arabic', () => {
    const out = html(
      '\\section{S}\\begin{table}\\caption{C}\\end{table}\\begin{figure}\\caption{D}\\end{figure}\\begin{t}X\\end{t}\\begin{IEEEproof}Y\\end{IEEEproof}',
      'journal',
      '\\newtheorem{t}{Theorem}[section]'
    );
    has(
      out,
      '<span class="caption-label">TABLE\u00a0I</span>',
      '<span class="caption-label">Fig.\u00a01.</span>',
      '<span class="theorem-head normalfont it">Theorem 1.1:</span>',
      '<span class="qed filled">■</span>'
    );
  });
  test('several citations are [1], [2], and with cite.sty in order: [1]–[3]', () => {
    const cite = (preamble: string) =>
      html(
        '\\cite{c,a,b}\\cite{a,c}\\begin{thebibliography}{3}\\bibitem{a}A\\bibitem{b}B\\bibitem{c}C\\end{thebibliography}',
        'journal',
        preamble
      ).replace(/<\/?a[^>]*>/g, '');
    has(cite(''), '[3], [1], [2][1], [3]');
    has(cite('\\usepackage{cite}'), '[1]–[3][1], [3]');
  });
  test('a layout the emulator doesn’t have is said', () => {
    const { diagnostics } = render('X.', 'compsoc');
    assert.deepStrictEqual(
      diagnostics.map((d) => [d.code, d.severity]),
      [['syntax/class-option', 'info']]
    );
  });
});
