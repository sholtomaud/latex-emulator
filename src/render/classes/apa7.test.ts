import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { printedPage } from '../document-css.ts';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const bstStyles = {
  apacite: readFileSync('src/assets/bst/apacite.bst', 'utf8'),
};
const bibFiles = {
  refs: readFileSync('fixtures/apa7-manuscript/refs.bib', 'utf8'),
};
const FRONT =
  '\\title{T}\\shorttitle{Short}\\authorsnames[1,2,{1,2}]{Ada, Bo, Cy}\\authorsaffiliations{{X, Y},Z}\\authornote{\\addORCIDlink{Ada}{0000}}\\abstract{S.}\\keywords{k}\\note{N}\\course{C}';
const render = (body: string, options = 'man,natbib', front = FRONT) =>
  renderDocument(
    `\\documentclass[${options}]{apa7}${front}\\begin{document}${body}\\end{document}`,
    { bibFiles, bstStyles }
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const has = (out: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(out.includes(p), `${p}\nin ${out}`);
};
const BREAK = '<div class="pagebreak"></div>';

describe('apa7', () => {
  test('the fixtures have nothing the emulator doesn’t know', () => {
    for (const name of ['manuscript', 'student'])
      assert.deepStrictEqual(
        renderDocument(
          readFileSync(`fixtures/apa7-${name}/input.tex`, 'utf8'),
          { bibFiles, bstStyles }
        ).diagnostics,
        []
      );
  });
  test('\\maketitle: the title page, the abstract’s, and the title again', () => {
    const out = html('\\maketitle Text.');
    has(
      out,
      '<header class="maketitle apa-page"><div class="fm-line apa-title">T</div><div class="fm-line apa-authors">Ada<sup>1</sup>, Bo<sup>2</sup>, and Cy<sup>1,2</sup></div><div class="fm-line apa-affiliation"><sup>1</sup>X, Y</div>',
      '<div class="fm-line apa-note">N</div><div class="apa-author-note"><div class="fm-line apa-heading">Author Note</div>',
      'Ada https://orcid.org/0000',
      `${BREAK}<div class="abstract"><div class="fm-line apa-heading">Abstract</div>`,
      '<span class="it">Keywords:</span> k</p></div>',
      `${BREAK}<h2 class="section">T</h2>`
    );
    assert.doesNotMatch(out, /apa-course/);
  });
  test('two authors, no numbers; a student’s course; no second title', () => {
    const out = html(
      '\\maketitle Text.',
      'stu,donotrepeattitle',
      '\\title{T}\\authorsnames{Ada, Bo}\\authorsaffiliations{X}\\course{C}'
    );
    has(
      out,
      'Ada and Bo</div><div class="fm-line apa-affiliation">X</div><div class="fm-line apa-course">C</div>'
    );
    assert.doesNotMatch(out, /<h2|abstract|<sup>/);
  });
  test('mask: nobody’s name', () => {
    const out = html('\\maketitle Text.', 'man,mask');
    assert.doesNotMatch(out, /Ada|X, Y|apa-note|Author Note/);
    has(out, 'apa-title');
  });
  test('the running head, on the first page too', () => {
    const text = (options: string, front = FRONT) =>
      render('\\maketitle', options, front).pageText!.map((t) => [
        t.on,
        t.text ?? t.folio,
      ]);
    assert.deepStrictEqual(text('man'), [
      ['all', 'SHORT'],
      ['all', true],
      ['first', 'SHORT'],
      ['first', true],
    ]);
    assert.deepStrictEqual(text('stu', '\\title{T}'), [
      ['all', true],
      ['first', true],
    ]);
    assert.match(String(text('man', '\\title{T}')[0][1]), /SHORTTITLE/);
  });
  const FLOATS =
    '\\begin{figure}\\caption{F}\\figurenote{Seen.}\\end{figure}\\begin{table}\\caption{G}\\tablenote{Said.}\\end{table}\\section{End}';
  test('tables, then figures, go to the end, or stay with floatsintext', () => {
    const out = html(FLOATS);
    const at = ['End', 'float table', 'float figure'].map((s) =>
      out.indexOf(s)
    );
    assert.deepStrictEqual(
      at,
      at.toSorted((a, b) => a - b)
    );
    has(
      out,
      `${BREAK}<div class="float table`,
      '<p class="float-note"><span class="it">Note.</span> Seen.</p>'
    );
    const inText = html(FLOATS, 'man,floatsintext');
    assert.ok(inText.indexOf('float figure') < inText.indexOf('End'));
  });
  test('run-in headings end in one point', () => {
    has(html('\\paragraph{Why}A.'), 'Why.');
    has(html('\\paragraph{Why?}A.'), 'Why?</');
  });
  test('appendices, with a letter when there are several', () => {
    const one = html('\\appendix\\section{M}\\label{a}See \\ref{a}.');
    has(one, `${BREAK}<h2 class="section appendix"`, 'Appendix<br>M', 'See A.');
    const two = html(
      '\\appendix\\section{M}\\begin{table}\\caption{G}\\end{table}\\section{}'
    );
    has(two, 'Appendix\u00a0A<br>M', 'Appendix\u00a0B</h2>', 'A1');
  });
  test('the references, by apacite, on a new page', () => {
    const out = html(
      '\\citep{odum_systems_1983,hau_promise_2004} \\citet{hau_promise_2004}\\bibliography{refs}'
    );
    has(out, `${BREAK}<h2`);
    assert.match(out, /<li><p>Hau, J\.\sL\., &amp;\sBakshi, B\.\sR\./);
    assert.ok(out.indexOf('Hau &amp;') < out.indexOf('Hau and'));
  });
  test('modes it doesn’t have are said', () => {
    assert.ok(
      render('x', 'jou').diagnostics.some(
        (d) => d.severity === 'info' && /jou/.test(d.message)
      )
    );
  });
});

test('double-spaced pages print as many lines as TeX’s', () => {
  const { geometry: g } = render('x');
  const p = printedPage(g);
  assert.strictEqual(p.topskip, g.baselineskip);
  // The first baseline, the head's and the foot's stay where they were.
  assert.ok(Math.abs(p.textTop + p.topskip - (g.textTop + g.topskip)) < 1e-9);
  assert.ok(Math.abs(p.textTop - p.headsep - (g.textTop - g.headsep)) < 1e-9);
  assert.ok(
    Math.abs(
      p.textTop +
        p.textHeight +
        p.footskip -
        (g.textTop + g.textHeight + g.footskip)
    ) < 1e-9
  );
  assert.ok(p.textHeight > g.textHeight + 12);
});
