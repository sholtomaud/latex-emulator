import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const bstStyles = {
  'apsrev4-2': readFileSync('src/assets/bst/apsrev4-2.bst', 'utf8'),
};
const bibFiles = {
  refs: readFileSync('fixtures/revtex-article/refs.bib', 'utf8'),
};
const render = (body: string, options = 'aps,prb,reprint') =>
  renderDocument(
    `\\documentclass[${options}]{revtex4-2}\\begin{document}${body}\\end{document}`,
    { bibFiles, bstStyles }
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const has = (out: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(out.includes(p), `${p}\nin ${out}`);
};
const FRONT =
  '\\title{T}\\author{Ada}\\email{a@x}\\homepage{x.org}\\affiliation{X}\\affiliation{Y}\\author{Bo}\\email[Contact author: ]{b@x}\\affiliation{Y}\\author{Cy}\\noaffiliation\\collaboration{The Z}\\received{May}\\preprint{P-1}\\pacs{1.2}\\keywords{tides}\\begin{abstract}S.\\end{abstract}';

describe('revtex4-2', () => {
  test('the fixtures have nothing the emulator doesn’t know', () => {
    for (const name of ['article', 'letter', 'preprint'])
      assert.deepStrictEqual(
        renderDocument(
          readFileSync(`fixtures/revtex-${name}/input.tex`, 'utf8'),
          { bibFiles, bstStyles }
        ).diagnostics,
        []
      );
  });
  test('groupedaddress: affiliations under their authors', () => {
    const out = html(`${FRONT}\\maketitle`);
    has(
      out,
      '<div class="fm-line revtex-authors">Ada<sup>∗</sup></div><div class="fm-line revtex-affiliation">X and</div><div class="fm-line revtex-affiliation">Y</div><div class="fm-line revtex-authors">Bo<sup>†</sup></div>',
      '<div class="fm-line revtex-collaboration">(The Z)</div><div class="fm-line revtex-dates">(Received May)</div><div class="abstract"><p>S.</p></div></header>',
      '<p class="thanks"><sup>∗</sup> a@x; x.org</p><p class="thanks"><sup>†</sup> Contact author: b@x</p>'
    );
    has(
      html(`${FRONT}\\maketitle`, 'runinaddress'),
      '<div class="fm-line revtex-affiliation">X and Y</div>'
    );
  });
  test('superscriptaddress: each affiliation once, with its number', () => {
    const { tree, pageText } = render(
      `${FRONT}\\maketitle`,
      'superscriptaddress,preprint,showpacs,showkeys'
    );
    has(
      serialize(tree),
      'Ada,<sup>1,\u202f2,\u202f∗</sup> Bo,<sup>2,\u202f†</sup> and Cy</div>',
      '<div class="fm-line revtex-affiliation"><sup>2</sup>Y</div>',
      '<div class="abstract-title">Abstract</div><p>S.</p><p class="noindent">PACS numbers: 1.2</p><p class="noindent">Keywords: tides</p>'
    );
    assert.deepStrictEqual(
      pageText?.map((t) => [t.on, t.text]),
      [['first', 'P-1']]
    );
    has(
      html(
        '\\author{A}\\affiliation{X}\\author{B}\\affiliation{X}\\maketitle',
        'superscriptaddress'
      ),
      'A<sup>1</sup> and B<sup>1</sup>'
    );
    has(
      html('\\title{T}\\maketitle', 'superscriptaddress'),
      '>T</div></header>'
    );
  });
  test('appendices: their headings, and equations by letter', () => {
    const out = html(
      '\\begin{equation}a\\end{equation}\\appendix\\section{One}\\begin{equation}b\\label{e}\\end{equation}\\subsection{Sub}\\section{}\\ref{e}\\appendix*\\section{Only}\\begin{equation}c\\end{equation}'
    );
    has(
      out,
      '(1)',
      '<h2 class="section appendix">Appendix A: One</h2>',
      '(A1)',
      '<span class="secnum">1.</span>Sub',
      '<h2 class="section appendix">Appendix B</h2>',
      '<p>A1</p>',
      '<h2 class="section appendix">Appendix: Only</h2>',
      '(A.1)'
    );
  });
  test('the acknowledgments have no heading in a Letter', () => {
    const body = '\\begin{acknowledgments}Thanks.\\end{acknowledgments}';
    has(html(body), '<h2 class="section">Acknowledgments</h2>');
    assert.doesNotMatch(html(body, 'prl'), /<h2/);
  });
  test('footnotes are references; \\onlinecite and \\textcite', () => {
    const out = html(
      'A\\footnote{Sorted by name.} \\cite{odum_systems_1983} \\onlinecite{odum_systems_1983} \\textcite{odum_systems_1983}. \\begin{widetext}Wide\\end{widetext}\\bibliography{refs}'
    );
    has(
      out,
      'A[1] [2] 2 Odum [2].',
      'Wide',
      '<div class="bib-rule"></div><ul class="thebibliography vmode labels-1"><li><p><span class="item-label">[1]</span>Sorted by name.</p></li>',
      '<em>Systems Ecology: An Introduction</em> (Wiley, New York, 1983).'
    );
    // Without \bibliography there is no list for them to go in.
    has(html('A\\footnote{B.}'), '<section class="footnotes">');
    has(
      html('A\\footnote{B.}\\bibliography{refs}', 'nofootinbib'),
      '<section class="footnotes">'
    );
  });
  test('ruledtabular, and what other societies’ options do', () => {
    has(
      html(
        '\\begin{table}\\begin{ruledtabular}\\begin{tabular}{l}a\\end{tabular}\\end{ruledtabular}\\end{table}'
      ),
      '<div class="ruled"><div class="tabular">'
    );
    assert.match(render('Hi.', 'aip').diagnostics[0].message, /aip/);
  });
  test('its entries’ parts: quotations and translations', () => {
    has(
      html('\\enquote{Q} \\translation{Tr}\\BibitemShut{Stop}'),
      '“Q” [Tr]</p>'
    );
  });
});
