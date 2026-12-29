import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const render = (body: string, options = '') =>
  renderDocument(
    `\\documentclass[11pt]{article}\\usepackage${options}{acl}\\title{T\\thanks{Paid.}}\\author{Ada \\\\ X \\And Bo \\\\ Y \\AND Cy}\\begin{document}${body}\\end{document}`,
    {
      bibFiles: {
        refs: '@book{a, author={Li, A}, title={T}, publisher={P}, year=2001}',
      },
      bstStyles: {
        plainnat: readFileSync('src/assets/bst/plainnat.bst', 'utf8'),
      },
    }
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);

describe('acl.sty', () => {
  test('the title page: rows of authors, each name first', () => {
    const { tree, diagnostics } = render(
      '\\maketitle\\begin{abstract}S.\\end{abstract}'
    );
    const out = serialize(tree);
    assert.deepStrictEqual(diagnostics, []);
    for (const part of [
      '<article class="latex-document venue acl twocolumn"><header class="maketitle"><div class="fm-line venue-title">T</div>',
      '<div class="venue-row"><div class="author"><p class="venue-name">Ada</p><p class="venue-line">X</p></div><div class="author"><p class="venue-name">Bo</p><p class="venue-line">Y</p></div></div><div class="venue-row"><div class="author"><p class="venue-name">Cy</p></div></div></header>',
      '<div class="abstract"><div class="abstract-title">Abstract</div>',
      'Paid.</p>',
    ])
      assert.ok(out.includes(part), `${part}\nin ${out}`);
  });
  test('review: nobody’s name', () => {
    const out = html('\\maketitle', '[review]');
    assert.match(out, /Anonymous ACL submission/);
    assert.doesNotMatch(out, /Ada|Paid/);
  });
  test('citations by author and year; its .bst isn’t here, and it says so', () => {
    const { tree, diagnostics } = render('\\citep{a}\\bibliography{refs}');
    assert.match(serialize(tree), /\(Li, 2001\)/);
    assert.deepStrictEqual(
      diagnostics.map((d) => [d.severity, d.code]),
      [['info', 'ref/unknown-bibliography-style']]
    );
    assert.match(diagnostics[0].message, /acl_natbib\.bst/);
  });
  test('\\And separates authors in article too', () => {
    const out = serialize(
      renderDocument(
        '\\documentclass{article}\\title{T}\\author{A \\And B}\\begin{document}\\maketitle\\end{document}'
      ).tree
    );
    assert.strictEqual(out.split('class="author"').length, 3);
  });
});

describe('ICML’s style', () => {
  const TITLE = String.raw`\twocolumn[
\icmltitle{A Title}
\icmlsetsymbol{equal}{*}

\begin{icmlauthorlist}
\icmlauthor{Ada Lovelace}{equal,a}
\icmlauthor{Bo Li}{equal,b,a}
\icmlauthor{Cy}{c}
\icmlauthor{Di}{}
\end{icmlauthorlist}
\icmlaffiliation{a}{Maths, London}
\icmlaffiliation{b}{Physics, Paris}
\icmlcorrespondingauthor{Ada Lovelace}{ada@x.org}
\icmlcorrespondingauthor{Bo Li}{bo@x.org}
\icmlkeywords{Machine Learning}
\vskip 0.3in
]
\printAffiliationsAndNotice{\icmlEqualContribution}`;
  const icml = (options: string, body = TITLE, year = 2027, preamble = '') =>
    renderDocument(
      `\\documentclass{article}\\usepackage${options}{icml${year}}${preamble}\\begin{document}${body}\\end{document}`,
      {
        bibFiles: {
          refs: '@book{a, author={Li, A}, title={T}, publisher={P}, year=2001}',
        },
        bstStyles: {
          plainnat: readFileSync('src/assets/bst/plainnat.bst', 'utf8'),
        },
      }
    );

  test('under review: no names, and the notice says so', () => {
    const { tree, diagnostics, title } = icml('');
    const out = serialize(tree);
    assert.deepStrictEqual(diagnostics, []);
    assert.strictEqual(title, 'A Title');
    assert.match(out, /Anonymous Authors<sup class="icml-mark">1</);
    assert.match(out, /Under review by the International Conference/);
    assert.doesNotMatch(out, /Ada|London|x\.org|Machine Learning<|0\.3in/);
  });
  test('accepted: names, marks, affiliations and the proceedings', () => {
    const out = serialize(icml('[accepted]').tree);
    for (const part of [
      '<span class="author">Ada Lovelace<sup class="icml-mark">*1</sup></span>',
      '<span class="author">Bo Li<sup class="icml-mark">*2 1</sup></span>',
      '<span class="author">Di</span>',
      '<sup class="icml-mark">*</sup>Equal contribution <sup class="icml-mark">1</sup>Maths, London <sup class="icml-mark">2</sup>Physics, Paris <sup class="icml-mark">3</sup>??. Correspondence to: Ada Lovelace &lt;ada@x.org&gt;, Bo Li &lt;bo@x.org&gt;.',
      'Proceedings of the 44th International Conference on Machine Learning</span>, PMLR, 2027.',
    ])
      assert.ok(out.includes(part), `${part}\nin ${out}`);
    assert.match(serialize(icml('[accepted]', TITLE, 2025).tree), /the 42nd /);
    assert.match(
      serialize(
        icml('[accepted]', '\\icmltitle{B}\\printAffiliationsAndNotice{}').tree
      ),
      /venue-title">B<.*<p class="thanks">\.<\/p>/
    );
  });
  test('the running head is the short title, or the title', () => {
    const [head] = icml('').pageText!;
    assert.deepStrictEqual(
      [head.on, head.text, head.bold, head.rule],
      ['all', 'A Title', true, true]
    );
    assert.strictEqual(
      icml('', TITLE, 2027, '\\icmltitlerunning{Short}').pageText![0].text,
      'Short'
    );
    assert.deepStrictEqual(icml('', 'Hi.').pageText, []);
  });
  test('citations by author and year; its .bst isn’t here, and it says so', () => {
    const { tree, diagnostics } = icml(
      '',
      '\\citep{a}\\bibliographystyle{icml2027}\\bibliography{refs}'
    );
    assert.match(serialize(tree), /\(Li, 2001\)/);
    assert.deepStrictEqual(
      diagnostics.map((d) => [d.severity, d.code]),
      [['info', 'ref/unknown-bibliography-style']]
    );
    assert.match(diagnostics[0].message, /icml2027\.bst/);
  });
});

describe('\\vskip and \\twocolumn in any class', () => {
  const plain = (body: string) =>
    renderDocument(
      `\\documentclass{article}\\begin{document}${body}\\end{document}`
    );
  test('a space of that length, its glue left out of the text', () => {
    const { tree, diagnostics } = plain(
      'A\\vskip 72bp plus 1fil minus 2pt B\\vskip-36bpC\\vskip0.5\\baselineskip D\\vskip E'
    );
    assert.deepStrictEqual(diagnostics, []);
    assert.match(
      serialize(tree),
      /A<\/p><div class="vskip" style="height: 72pt"><\/div><p[^>]*>B<\/p><div class="vskip" style="margin-top: -36pt"><\/div><p[^>]*>C<\/p><p[^>]*>D<\/p><p[^>]*>E</
    );
  });
  test('\\twocolumn is said not to be laid out, and keeps its text', () => {
    const { tree, diagnostics } = plain('\\twocolumn[Across.] In columns.');
    assert.match(serialize(tree), /Across\..*In columns\./);
    assert.deepStrictEqual(
      diagnostics.map((d) => d.code),
      ['syntax/twocolumn']
    );
  });
});
