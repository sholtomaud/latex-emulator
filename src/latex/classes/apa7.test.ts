import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toLatex } from '../ast/to-latex.ts';
import { parse } from '../parser/parser.ts';
import { apaFront, apaOptions, csv, markText } from './apa7.ts';
import { classLayout } from './layout.ts';

const layout = (...options: string[]) => classLayout({ name: 'apa7', options });
const nodes = (source: string) => parse(source).root.children;

describe('apa7.cls as data', () => {
  test('a manuscript: 12pt, double-spaced, an inch all round', () => {
    const { geometry: g, css, ...l } = layout('man', 'natbib');
    assert.strictEqual(css, 'apa');
    assert.deepStrictEqual(
      [g.fontSize, g.paperWidth, g.textLeft, g.folio],
      [12, 614.295, 72.27, false]
    );
    assert.ok(Math.abs(g.baselineskip - 14.5 * 1.655) < 1e-9);
    assert.ok(Math.abs(g.textWidth - 6.5 * 72.27) < 0.01);
    assert.ok(l.floatsAtEnd);
    assert.strictEqual(l.bibliographyStyle, 'apacite');
    assert.strictEqual(l.sectionNumber([2], false), '');
    assert.strictEqual(l.sectionNumber([2], true), 'B');
  });
  test('its options', () => {
    assert.strictEqual(layout('man', '11pt').geometry.fontSize, 10.95);
    assert.ok(layout('man', 'a4paper').geometry.paperWidth < 600);
    assert.ok(!layout('man', 'floatsintext').floatsAtEnd);
    assert.strictEqual(layout('man').natbib, null);
    assert.strictEqual(layout('man').bibliographyStyle, undefined);
    assert.ok(apaOptions(['stu']).student);
    assert.ok(!apaOptions(['man', 'donotrepeattitle']).repeatTitle);
    // The class's own default is jou.
    assert.deepStrictEqual(apaOptions([]).other, ['jou']);
    assert.deepStrictEqual(apaOptions(['doc', 'biblatex']).other, [
      'doc',
      'biblatex',
    ]);
  });
});

describe('the front matter', () => {
  test('lists with commas, each part in braces or not', () => {
    const parts = (s: string) => csv(nodes(s)).map(toLatex);
    assert.deepStrictEqual(parts('A, {B, C} ,\n D\\"o, '), [
      'A',
      'B, C',
      'D\\"{o}',
    ]);
    assert.deepStrictEqual(parts(''), []);
  });
  test('from the preamble or the document, the last one counts', () => {
    const front = apaFront(
      nodes(
        '\\title{Old}\\authorsnames[1,{1, 2}]{Ada, Bo}\\authorsaffiliations{{X, Y}, Z}\\course{C}\\duedate{D}\\begin{document}\\title{New}\\abstract{S.}\\end{document}'
      )
    );
    assert.strictEqual(toLatex(front.title), 'New');
    assert.deepStrictEqual(
      front.authors.map((a) => [toLatex(a.name), markText(a.marks!)]),
      [
        ['Ada', '1'],
        ['Bo', '1,2'],
      ]
    );
    assert.deepStrictEqual(front.affiliations.map(toLatex), ['X, Y', 'Z']);
    assert.deepStrictEqual(front.course.map(toLatex), ['C', 'D']);
    assert.strictEqual(toLatex(front.abstract!), 'S.');
    assert.strictEqual(front.keywords, null);
  });
  test('\\author and \\affiliation are the old names', () => {
    const front = apaFront(nodes('\\author{Ada}\\affiliation{X}'));
    assert.strictEqual(front.authors[0].marks, null);
    assert.strictEqual(front.affiliations.length, 1);
    assert.deepStrictEqual(apaFront([]).authors, []);
  });
});
