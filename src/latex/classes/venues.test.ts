import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../parser/parser.ts';
import { analyzeDocument } from '../document/structure.ts';
import { classLayout } from './layout.ts';

const layout = (source: string) =>
  classLayout(analyzeDocument(parse(source).root).documentClass);
/** TeX points as centimetres. */
const cm = (pt: number) => Math.round((pt / 72.27) * 2.54 * 100) / 100;

describe('acl.sty, from the numbers ACL publishes', () => {
  test('A4, 2.5cm margins, two 7.7cm columns 24.7cm high', () => {
    const l = layout('\\documentclass{article}\\usepackage[review]{acl}');
    const { geometry: g } = l;
    assert.strictEqual(l.css, 'venue acl');
    assert.deepStrictEqual(
      [
        g.paperWidth,
        g.textLeft,
        g.textTop,
        g.columnSep!,
        g.textHeight,
        g.parindent,
      ].map(cm),
      [21, 2.5, 2.5, 0.6, 24.7, 0.4]
    );
    assert.strictEqual(cm((g.textWidth - g.columnSep!) / 2), 7.7);
    assert.strictEqual(g.fontSize, 10.95);
    assert.strictEqual(l.bibliographyStyle, 'acl_natbib');
    assert.strictEqual(g.folio, undefined);
  });
  test('an accepted paper has no page numbers', () => {
    const folio = (options: string) =>
      layout(`\\documentclass{article}\\usepackage${options}{acl}`).geometry
        .folio;
    assert.strictEqual(folio(''), false);
    assert.strictEqual(folio('[preprint]'), undefined);
  });
  test('only with article', () => {
    assert.strictEqual(layout('\\documentclass{article}').css, null);
    assert.strictEqual(
      layout('\\documentclass{report}\\usepackage{acl}').css,
      'report'
    );
  });
});

describe('ICML’s style, from the numbers its example paper gives', () => {
  test('letter, 6.75in by 9in, two columns 0.25in apart, 10pt on 11', () => {
    const l = layout('\\documentclass{article}\\usepackage{icml2027}');
    const { geometry: g } = l;
    const inches = (pt: number) => Math.round((pt / 72.27) * 1000) / 1000;
    assert.strictEqual(l.css, 'venue icml');
    assert.deepStrictEqual(
      [
        g.paperWidth,
        g.textWidth,
        g.textHeight,
        g.textLeft,
        g.textTop,
        g.columnSep!,
      ].map(inches),
      [8.5, 6.75, 9, 0.75, 1, 0.25]
    );
    assert.deepStrictEqual(
      [g.fontSize, g.baselineskip, g.parindent, g.sizes.footnotesize.fontSize],
      [10, 11, 0, 9]
    );
    assert.strictEqual(l.headingNumber!([2, 1]), '2.1.');
  });
});
