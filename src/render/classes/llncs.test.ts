import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const FIXTURE = readFileSync('fixtures/llncs-basic/input.tex', 'utf8');
const render = (body: string, options = '') =>
  renderDocument(
    `\\documentclass[${options}]{llncs}\\begin{document}${body}\\end{document}`
  );
const html = (body: string, options?: string) =>
  serialize(render(body, options).tree);

describe('llncs (ADR 0073)', () => {
  test('a whole paper has nothing to complain about', () => {
    const r = renderDocument(FIXTURE, {
      bibFiles: { refs: readFileSync('fixtures/llncs-basic/refs.bib', 'utf8') },
      bstStyles: {
        splncs04: readFileSync('src/assets/bst/splncs04.bst', 'utf8'),
      },
    });
    assert.deepStrictEqual(r.diagnostics, []);
    const out = serialize(r.tree);
    assert.match(out, /^<article class="latex-document llncs">/);
    assert.match(out, /<span class="item-label">1\.<\/span>/);
    assert.match(out, /Lecture|Odum/);
  });
  test('the title page: names, numbered institutes, ORCID and e-mail', () => {
    const out = html(
      '\\title{T}\\subtitle{S}\\author{A\\inst{1}\\orcidID{0000-1} \\and B\\inst{2} \\and C}\\institute{X \\email{a@b.org} \\and Y}\\maketitle'
    );
    assert.match(
      out,
      /<div class="fm-line llncs-title">T<\/div><div class="fm-line llncs-subtitle">S<\/div>/
    );
    assert.match(
      out,
      /<span class="author">A<sup>1<\/sup><sup>\[0000−1\]<\/sup><\/span>, <span class="author">B<sup>2<\/sup><\/span>, and <span class="author">C<\/span>/
    );
    assert.match(
      out,
      /<p><sup class="inst-number">1<\/sup>X <span class="tt">a@b\.org<\/span><\/p>/
    );
  });
  test('one institute has no number', () => {
    const out = html('\\title{T}\\author{A}\\institute{X}\\maketitle');
    assert.match(out, /<div class="llncs-institutes"><p>X<\/p>/);
    assert.doesNotMatch(
      html('\\title{T}\\author{A}\\maketitle'),
      /llncs-institutes/
    );
  });
  test('the abstract and its keywords run in; so do low headings', () => {
    const out = html(
      '\\begin{abstract}We.\\keywords{a \\and b}\\end{abstract}\\subsubsection{Deep.} Text.\\paragraph{Low.} More.'
    );
    assert.match(
      out,
      /<div class="abstract"><p class="noindent"><span class="abstract-label bf">Abstract\.<\/span>We\.<\/p><p class="keywords"><span class="bf">Keywords:<\/span>a · b<\/p><\/div>/
    );
    assert.match(
      out,
      /<p class="runin"><span class="runin-heading subsubsection">Deep\.<\/span>Text\.<\/p>/
    );
  });
  test('its theorems, a proof with its box, and credits', () => {
    const out = html(
      '\\begin{theorem}[Name]\\label{t}So.\\end{theorem}\\begin{proof}By \\ref{t}. \\qed\\end{proof}\\begin{claim}\\begin{itemize}\\item x\\end{itemize}\\end{claim}\\begin{credits}\\subsubsection{\\ackname} Thanks. \\subsubsection{\\discintname} None.\\end{credits}'
    );
    assert.match(
      out,
      /<div class="theorem it"><p class="noindent"><span class="theorem-head normalfont bf">Theorem 1 \(Name\)\.<\/span>So\.<\/p><\/div>/
    );
    assert.match(out, /By 1\. <span class="qed">□<\/span>/);
    // Something other than text first: the heading has the line to itself.
    assert.match(
      out,
      /<p class="noindent"><span class="theorem-head normalfont it">Claim\.<\/span><\/p><ul/
    );
    assert.match(
      out,
      /<div class="credits"><p class="runin"><span class="runin-heading subsubsection">Acknowledgments\.<\/span>Thanks\.<\/p><p class="runin"><span class="runin-heading subsubsection">Disclosure of Interests\./
    );
  });
  test('envcountsect numbers them 1.1, and starts again in each section', () => {
    const lemma = '\\begin{lemma}x\\end{lemma}';
    const out = html(
      `\\section{A}${lemma}${lemma}\\section{B}${lemma}`,
      'envcountsect'
    );
    assert.deepStrictEqual(out.match(/Lemma [\d.]+/g), [
      'Lemma 1.1.',
      'Lemma 1.2.',
      'Lemma 2.1.',
    ]);
  });
  test('captions, and runs of citations', () => {
    const out = html(
      '\\begin{figure}\\caption{F}\\end{figure}\\cite{a,b,c,d}\\begin{thebibliography}{9}\\bibitem{a}1\\bibitem{b}2\\bibitem{x}3\\bibitem{c}4\\bibitem{d}5\\bibitem{e}6\\end{thebibliography}\\cite[p.~1]{b,x,c}'
    );
    assert.match(out, /Fig\.\u202f1\. /);
    assert.match(out.replace(/<[^>]*>/g, ''), /\[1,\u2009?.?2,.?4,.?5\]/);
    assert.match(out.replace(/<[^>]*>/g, ''), /\[2–4, p\.\u00a01\]/);
  });
  test('running heads: the short forms, or the names without their marks', () => {
    const front =
      '\\title{A long title}\\author{Ada\\inst{1} \\and Bo\\inst{2}}';
    assert.strictEqual(render(front).pageText, undefined);
    const texts = (extra: string) =>
      render(front + extra, 'runningheads').pageText!.map((t) => t.text);
    assert.deepStrictEqual(texts(''), [
      undefined,
      'Ada and Bo',
      'A long title',
      undefined,
    ]);
    assert.deepStrictEqual(
      texts('\\titlerunning{Short}\\authorrunning{A. et al.}').slice(1, 3),
      ['A. et al.', 'Short']
    );
  });
});

describe('theorems in other classes', () => {
  const article = (preamble: string, body: string) =>
    renderDocument(
      `\\documentclass{article}${preamble}\\begin{document}${body}\\end{document}`
    );
  test('one the document doesn’t define: a warning that offers to', () => {
    const r = article('', '\\begin{lemma}x\\end{lemma}');
    const d = r.diagnostics.find((x) => x.code === 'syntax/undefined-theorem')!;
    assert.match(d.message, /no lemma environment/);
    assert.strictEqual(
      d.fixes![0].edits[0].text,
      '\\newtheorem{lemma}{Lemma}\n'
    );
    assert.match(serialize(r.tree), /x/);
    // Only half a document: nowhere to put it.
    const bare = renderDocument('\\begin{lemma}x\\end{lemma}').diagnostics;
    assert.strictEqual(
      bare.find((x) => x.code === 'syntax/undefined-theorem')!.fixes,
      undefined
    );
  });
  test('\\newtheorem, under any name', () => {
    const r = article(
      '\\newtheorem{fact}{\\emph{Fact}}',
      '\\begin{fact}[N]x\\end{fact}'
    );
    assert.deepStrictEqual(r.diagnostics, []);
    assert.match(serialize(r.tree), /<em>Fact<\/em> 1 \(N\)<\/span>x/);
  });
  test('amsthm: notes in ordinary type, and a box that ends each proof', () => {
    const r = article(
      '\\usepackage{amsthm}\\newtheorem{fact}{Fact}',
      '\\begin{fact}[N]x\\end{fact}\\begin{proof}[Why]y\\end{proof}\\begin{proof}\\begin{itemize}\\item z\\end{itemize}\\end{proof}'
    );
    const out = serialize(r.tree);
    assert.match(
      out,
      /<div class="theorem it plain-skip">.*Fact 1 <span class="theorem-note rm">\(N\)<\/span>\.<\/span>x/
    );
    assert.match(out, />Why\.<\/span>y<span class="qed">□<\/span>/);
    assert.match(
      out,
      /<\/ul><p class="noindent"><span class="qed">□<\/span><\/p>/
    );
  });
});
