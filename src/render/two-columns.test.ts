import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { articleGeometry, toBp } from '../latex/classes/article.ts';
import { geometryCss, printedPage } from './document-css.ts';
import { serialize } from './hnode.ts';
import { renderDocument } from './render-document.ts';

const render = (body: string, options = 'twocolumn', preamble = '') =>
  renderDocument(
    `\\documentclass[${options}]{article}\\title{T}${preamble}\\begin{document}${body}\\end{document}`
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const page = articleGeometry({
  size: 10,
  paper: 'a4paper',
  twocolumn: true,
});

describe('article in two columns', () => {
  test('the abstract is a section, and \\newpage ends the column', () => {
    assert.strictEqual(
      html('\\begin{abstract}A\\end{abstract}\\newpage B\\clearpage C'),
      '<article class="latex-document twocolumn"><h2 class="section">Abstract</h2><p class="noindent">A</p><div class="columnbreak"></div><p>B</p><div class="pagebreak"></div><p>C</p></article>'
    );
  });
  test('with a title page, the abstract keeps its own page', () => {
    const out = html(
      '\\begin{abstract}A\\end{abstract}',
      'twocolumn,titlepage'
    );
    assert.match(out, /class="abstract titlepage"/);
  });
  test('figure* and table* are as wide as the page, others as a column', () => {
    const rule = '\\begin{tabular}{p{0.5\\linewidth}}x\\end{tabular}';
    const half = (n: number) => String(Math.round(toBp(n / 2) * 100) / 100);
    const out = html(
      `\\begin{table*}${rule}\\end{table*}\\begin{table}${rule}\\end{table}`,
      'twocolumn,a4paper'
    );
    const [wide, narrow] = out.split('class="float table').slice(1);
    assert.match(wide, /^ wide"/);
    assert.match(narrow, /^"/);
    assert.ok(wide.includes(half(452).slice(0, 5)), wide);
    assert.ok(narrow.includes(half(221).slice(0, 5)), narrow);
  });
  test('in one column they are ordinary floats', () => {
    assert.match(
      html('\\begin{table*}x\\end{table*}', ''),
      /class="float table"/
    );
  });
  test('geometry’s columnsep, when the class has two columns', () => {
    const sep = (options: string) =>
      render('x', options, '\\usepackage[columnsep=20pt]{geometry}').geometry
        .columnSep;
    assert.strictEqual(sep('twocolumn'), 20);
    assert.strictEqual(sep(''), undefined);
  });
  test('the printed page has room under each last line', () => {
    const css = geometryCss(page);
    assert.match(css, /--columnsep: 9\.9626pt/);
    assert.match(css, /--first-line-offset: 0pt/);
    const g = printedPage(page);
    assert.ok(g.textHeight > page.textHeight + 2);
    // The page number stays where it was.
    assert.strictEqual(
      Math.round((g.textHeight + g.footskip) * 1000),
      Math.round((page.textHeight + page.footskip) * 1000)
    );
    const one = articleGeometry({ size: 10, paper: 'a4paper' });
    assert.strictEqual(printedPage(one), one);
  });
});
