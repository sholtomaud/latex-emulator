import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toLatex } from '../ast/to-latex.ts';
import { parse } from '../parser/parser.ts';
import { classLayout } from './layout.ts';
import { noteMark, revtexFront, revtexNotes, revtexOptions } from './revtex.ts';

const layout = (...options: string[]) =>
  classLayout({ name: 'revtex4-2', options });

describe('revtex4-2.cls as data', () => {
  test('a journal’s page, in one column or two', () => {
    const { geometry: g, css } = layout('aps', 'prb', 'reprint');
    assert.strictEqual(css, 'revtex');
    assert.deepStrictEqual(
      [g.textWidth, g.columnSep, g.textHeight, g.baselineskip, g.folio],
      [510, 18, 672, 11.5, false]
    );
    assert.strictEqual(layout().geometry.columnSep, undefined);
    const letter = layout('prl', 'twocolumn');
    assert.strictEqual(letter.css, 'revtex letters');
    assert.strictEqual(letter.geometry.baselineskip, 12);
    assert.strictEqual(letter.numberedLevels, 0);
  });
  test('a manuscript: 12pt at one and a half spacing', () => {
    const { geometry: g, css } = layout('preprint', 'a4paper');
    assert.strictEqual(css, 'revtex manuscript preprint');
    assert.deepStrictEqual(
      [g.textWidth, g.fontSize, g.baselineskip, g.columnSep, g.folio],
      [468, 12, 21, undefined, undefined]
    );
    const tight = layout('preprint', 'tightenlines');
    assert.strictEqual(tight.geometry.baselineskip, 14);
    assert.strictEqual(tight.css, 'revtex manuscript preprint tight');
    assert.strictEqual(layout('11pt', 'twocolumn').geometry.columnSep, 10);
  });
  test('the last of two opposite options counts', () => {
    const o = (...options: string[]) => revtexOptions(options);
    assert.ok(o('preprint', 'reprint').twocolumn);
    assert.ok(!o('twocolumn', 'onecolumn').twocolumn);
    assert.ok(o('superscriptaddress').superscript);
    assert.ok(!o('superscriptaddress', 'groupedaddress').superscript);
    assert.ok(o('footinbib').footinbib);
    assert.ok(!o('nofootinbib').footinbib);
    assert.deepStrictEqual(o('aip', 'prl').other, ['aip']);
  });
  test('headings are I., A., 1. and a.; in an appendix A, 1. and a.', () => {
    const l = layout();
    const numbers = [[2], [2, 1], [2, 1, 3], [2, 1, 3, 4]];
    assert.deepStrictEqual(
      numbers.map((c) => l.headingNumber!(c, false)),
      ['II.', 'A.', '3.', 'd.']
    );
    assert.deepStrictEqual(
      numbers.map((c) => l.headingNumber!(c, true)),
      ['B.', '1.', 'c.', '4.']
    );
    assert.strictEqual(
      l.sectionNumber([2, 1, 3, 4], false),
      'II\u202fA\u202f3\u202fd'
    );
    assert.strictEqual(
      l.sectionNumber([2, 1, 3, 4], true),
      'B\u202f1\u202fc\u202f4'
    );
    assert.strictEqual(l.floatNumber!('table', 2), 'II');
    assert.strictEqual(l.floatNumber!('figure', 2), '2');
  });
  test('marks for notes, as \\@fnsymbol goes', () => {
    assert.deepStrictEqual([1, 2, 5, 6, 11].map(noteMark), [
      '∗',
      '†',
      '¶',
      '∗∗',
      '∗∗∗',
    ]);
  });
  test('the title page: who shares which affiliation', () => {
    const front = revtexFront(
      parse(
        '\\documentclass{revtex4-2}\\begin{document}\\affiliation{Nobody’s}\\title{T}\\author{A}\\email[at ]{a@x}\\author{B}\\affiliation{X}\\affiliation{Y}\\author{C}\\noaffiliation\\author{D}\\collaboration{E}\\affiliation{Z}\\published{May}\\date{June}\\preprint{P}\\pacs{1}\\keywords{k}\\begin{abstract}S\\end{abstract}\\end{document}'
      ).root.children
    );
    const names = (list: { text: Parameters<typeof toLatex>[0] }[]) =>
      list.map((n) => toLatex(n.text)).join();
    assert.deepStrictEqual(
      front.groups.map((g) => [
        names(g.authors),
        names(g.affiliations),
        names(g.collaborations),
      ]),
      [
        ['', 'Nobody’s', ''],
        ['A,B', 'X,Y', ''],
        ['C', '', ''],
        ['D', 'Z', 'E'],
      ]
    );
    assert.deepStrictEqual(
      front.dates.map((d) => d.word),
      ['Dated:\u00a0', 'Published ']
    );
    assert.strictEqual(front.preprints.length, 1);
  });
  test('what it adds for BibTeX', () => {
    const { keys, bib } = revtexNotes(['nolongbibliography'], ['A {b}.']);
    assert.deepStrictEqual(keys, ['REVTEX42Control', 'apsrev42Control']);
    assert.match(bib, /^@FOOTNOTE\{Note1,key="Note1",note=\{A \{b\}\.\}\}$/m);
    assert.match(bib, /title="",year/);
    assert.match(revtexNotes([], []).bib, /title="0",year/);
  });
});
