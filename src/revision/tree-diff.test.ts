import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderDocument } from '../render/render-document.ts';
import { serialize } from '../render/hnode.ts';
import { diffTrees } from './tree-diff.ts';

const today = new Date(2026, 11, 28);
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const side = (source: string) => ({
  source,
  tree: renderDocument(source, { today, sources: true }).tree,
});
const diff = (a: string, b: string) =>
  serialize(diffTrees(side(doc(a)), side(doc(b))))
    .replace(/^<article class="latex-document">|<\/article>$/g, '')
    .replace(/ class="noindent"/g, '');
const del = (s: string) => `<span class="rev-del">${s}</span>`;
const ins = (s: string) => `<span class="rev-ins">${s}</span>`;

describe('diffTrees', () => {
  test('nothing changed: the new page as it is', () => {
    for (const name of fs.readdirSync('fixtures')) {
      const file = `fixtures/${name}/input.tex`;
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(
        serialize(diffTrees(side(src), side(src))),
        serialize(renderDocument(src, { today }).tree),
        name
      );
    }
  });

  test('changed words: the old struck, then the new', () => {
    assert.equal(
      diff('The cat sat on the mat.', 'The dog sat on the mat.'),
      `<p>The ${del('cat')}${ins('dog')} sat on the mat.</p>`
    );
  });

  test('inside emphasis, and emphasis itself', () => {
    assert.equal(
      diff('A \\emph{very old} story here.', 'A \\emph{very new} story here.'),
      `<p>A <em>very </em>${del('<em>old</em>')}${ins('<em>new</em>')} story here.</p>`
    );
    assert.equal(
      diff('A plain word is here.', 'A \\textbf{plain} word is here.'),
      `<p>A ${del('plain')}${ins('<span class="bf">plain</span>')} word is here.</p>`
    );
  });

  test('whole paragraphs in and out', () => {
    assert.equal(
      diff(
        'One is first.\n\nTwo is out.',
        'One is first.\n\nNow for something.'
      ),
      '<p>One is first.</p><p class="rev-del">Two is out.</p><p class="rev-ins">Now for something.</p>'
    );
  });

  test('a rewritten sentence is not a word salad', () => {
    const html = diff(
      'Alpha beta gamma delta the epsilon zeta.',
      'One two three four the five six.'
    );
    assert.equal((html.match(/rev-del/g) ?? []).length, 1);
  });

  test('formulas change as a whole; labels don’t count', () => {
    const html = diff(
      'Take $x^2$ and $y$.\n\\begin{equation}a=1\\end{equation}',
      'Take $x^3$ and $y$.\n\\begin{equation}a=1\\label{e}\\end{equation}'
    );
    assert.equal((html.match(/rev-del/g) ?? []).length, 1);
    assert.match(html, /rev-del"><math><msup><mi>x<\/mi><mn>2/);
  });

  test('renumbering alone is not a change', () => {
    const html = diff(
      '\\section{Methods}\\label{m}\nSee Section~\\ref{m}.',
      '\\section{New}\nHello there.\n\\section{Methods}\\label{m}\nSee Section~\\ref{m}.'
    );
    assert.match(html, /<h2 class="section rev-ins">.*New<\/h2>/);
    assert.match(
      html,
      /<h2 class="section"><span class="secnum">2<\/span>Methods/
    );
    assert.match(html, /<p>See Section\u00a02\.<\/p>/);
    assert.ok(!html.includes('rev-del'));
  });

  test('list items, table cells and rows', () => {
    const list = (items: string[]) =>
      `\\begin{itemize}${items.map((i) => `\\item ${i}`).join('\n')}\\end{itemize}`;
    assert.match(
      diff(list(['one thing', 'two']), list(['one thing', 'extra', 'two'])),
      /<li class="rev-ins">.*extra/
    );
    const table = (rows: string) => `\\begin{tabular}{ll}${rows}\\end{tabular}`;
    const html = diff(
      table('a b c & 1 \\\\ d & 4'),
      table('a b c & 2 \\\\ d & 4 \\\\ e & 5')
    );
    assert.match(
      html,
      /<span class="rev-del">1<\/span><span class="rev-ins">2/
    );
    assert.match(html, /<tr class="rev-ins">.*e<\/td>/);
  });

  test('code changes line by line', () => {
    const code = (l: string) =>
      `\\begin{lstlisting}\nint a;\n${l}\n\\end{lstlisting}`;
    const html = diff(code('int b;'), code('int c;'));
    assert.match(html, /<p class="lst-line rev-del">/);
    assert.match(html, /<p class="lst-line rev-ins">/);
  });

  test('a footnote added is marked where it is and in the notes', () => {
    const html = diff('Some text here.', 'Some text\\footnote{A note.} here.');
    assert.match(html, /<span class="rev-ins"><sup class="footnote-mark">1/);
    assert.match(html, /<section class="footnotes rev-ins">/);
  });
});
