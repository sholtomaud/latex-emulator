import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { keyText } from '../ast/to-latex.ts';
import { parse } from '../parser/parser.ts';
import { classLayout } from './layout.ts';
import { authorSeparator, llncsFront, splitAt } from './llncs.ts';

const cm = (x: number) => (x * 72.27) / 2.54;
const layout = (...options: string[]) =>
  classLayout({ name: 'llncs', options });

describe('llncs.cls as data', () => {
  test('the page: 12.2 by 19.3 cm, 63pt in, no page number', () => {
    const { geometry: g } = layout();
    assert.strictEqual(g.textWidth, cm(12.2));
    assert.strictEqual(g.textHeight, cm(19.3));
    assert.strictEqual(g.textLeft, 72.27 + 63);
    assert.strictEqual(g.headsep, 16);
    assert.strictEqual(g.folio, false);
    // \footnotesize is \small.
    assert.deepStrictEqual(g.sizes.footnotesize, g.sizes.small);
  });
  test('names, numbers and labels', () => {
    const l = layout();
    assert.strictEqual(l.sectionNumber([1, 2], false), '1.2');
    assert.strictEqual(l.bibLabel('3'), '3.');
    assert.strictEqual(l.captions.figure, 'Fig.\u202f');
    assert.strictEqual(l.itemizeLabels[0], '–');
    assert.strictEqual(l.numberedLevels, 2);
    assert.ok(l.runIn.has('subsubsection'));
  });
  test('theorems: each counted apart, together, or within the section', () => {
    const lemma = (...o: string[]) => {
      const { counter, within } = layout(...o).theorems.lemma;
      return [counter, within];
    };
    assert.deepStrictEqual(lemma(), ['lemma', undefined]);
    assert.deepStrictEqual(lemma('envcountsame'), ['theorem', undefined]);
    assert.deepStrictEqual(lemma('envcountsect'), ['lemma', 'section']);
    assert.strictEqual(layout().theorems.claim.counter, null);
  });
  test('the title page, wherever it is written', () => {
    const f = llncsFront(
      parse(
        '\\title{Old}\\begin{document}\\title{T}\\subtitle{S}\\author{A\\inst{1} \\and B}\\institute{X \\and Y}\\authorrunning{A. et al.}\\end{document}'
      ).root.children
    );
    assert.strictEqual(keyText(f.title), 'T');
    assert.strictEqual(keyText(f.runningTitle), 'T');
    assert.strictEqual(keyText(f.subtitle!), 'S');
    assert.strictEqual(f.authors.length, 2);
    assert.strictEqual(f.institutes.length, 2);
    assert.strictEqual(keyText(f.runningAuthors!), 'A. et al.');
    const none = llncsFront([]);
    assert.deepStrictEqual(
      [none.title, none.subtitle, none.authors, none.runningAuthors],
      [[], null, [], null]
    );
  });
  test('between names: a comma, then “and”', () => {
    assert.strictEqual(authorSeparator(1, 2), ' and ');
    assert.strictEqual(authorSeparator(1, 3), ', ');
    assert.strictEqual(authorSeparator(2, 3), ', and ');
    assert.deepStrictEqual(splitAt([], 'and'), []);
  });
});

describe('the other classes', () => {
  test('article, and a class that isn’t known, are article', () => {
    for (const cls of [undefined, { name: 'article', options: [] }]) {
      const l = classLayout(cls);
      assert.strictEqual(l.css, null);
      assert.strictEqual(l.natbib, null);
      assert.strictEqual(l.geometry.textWidth, 345);
      assert.strictEqual(l.bibLabel('3'), '[3]');
      assert.strictEqual(l.sectionNumber([1, 2, 3], false), '1.2.3');
    }
  });
  test('elsarticle: natbib, and a full stop after heading numbers', () => {
    const l = classLayout({ name: 'elsarticle', options: ['authoryear'] });
    assert.ok(l.natbib!.includes('authoryear'));
    assert.strictEqual(l.headingNumber!([2, 1]), '2.1.');
    assert.strictEqual(l.indentAfterHeading, true);
  });
});
