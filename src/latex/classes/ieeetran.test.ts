import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toLatex } from '../ast/to-latex.ts';
import type { Node } from '../ast/nodes.ts';
import { parse } from '../parser/parser.ts';
import { authorColumns, runningHeads, takeThanks } from './ieeetran.ts';
import { classLayout } from './layout.ts';

const layout = (...options: string[]) =>
  classLayout({ name: 'IEEEtran', options });
const nodes = (s: string): Node[] => parse(s).root.children;
const near = (a: number, b: number, by = 0.01) =>
  assert.ok(Math.abs(a - b) < by, `${a} for ${b}`);

describe('IEEEtran.cls as data', () => {
  test('the page: 58 lines in a journal, 56 in a conference', () => {
    const { geometry: g, css } = layout('journal');
    assert.strictEqual(css, 'ieee');
    assert.deepStrictEqual(
      [g.textWidth, g.columnSep, g.textHeight, g.parindent, g.folio],
      [516, 12, 696, 10, false]
    );
    // 1in + \topmargin + \headheight + \headsep, and under a pixel.
    near(g.textTop, 52.68, 1);
    const conf = layout('conference', 'a4paper');
    assert.strictEqual(conf.css, 'ieee conference');
    assert.strictEqual(conf.geometry.textHeight, 672);
    near(conf.geometry.textLeft, (597.508 - 516) / 2, 0.01);
    assert.strictEqual(
      layout('12pt').geometry.sizes.normalsize.baselineskip,
      13.92
    );
  });
  test('headings are I, A, 1) and a); references to them II-B1a', () => {
    const l = layout();
    assert.strictEqual(l.sectionNumber([2, 2, 1, 1], false), 'II-B1a');
    assert.strictEqual(l.sectionNumber([2], true), 'B');
    assert.deepStrictEqual(
      [[4], [4, 2], [4, 2, 3], [4, 2, 3, 1]].map((c) => l.headingNumber!(c)),
      ['IV.', 'B.', '3)', 'a)']
    );
  });
  test('floats, lists and theorems', () => {
    const l = layout();
    assert.strictEqual(l.floatNumber!('table', 4), 'IV');
    assert.strictEqual(l.floatNumber!('figure', 4), '4');
    assert.deepStrictEqual(
      [1, 2, 3, 4].map((d) => l.enumerateLabel!(d, 2)),
      ['2)', 'b)', 'ii)', 'B)']
    );
    assert.strictEqual(l.theoremSection!([3], false), '3');
    assert.strictEqual(l.theoremSection!([3], true), 'C');
  });
  test('options it isn’t laid out for', () => {
    assert.deepStrictEqual(layout('journal', 'compsoc').otherOptions, [
      'compsoc',
    ]);
  });
});

describe('IEEEtran’s title page', () => {
  test('authors in columns', () => {
    const columns = authorColumns(
      nodes(
        '\\IEEEauthorblockN{A}\n\\IEEEauthorblockA{X\\\\Y}\\and \\IEEEauthorblockN{B}'
      )
    );
    assert.deepStrictEqual(
      columns.map((c) => c.map((b) => [b.kind, toLatex(b.children)])),
      [
        [
          ['name', 'A'],
          ['affiliation', 'X\\\\Y'],
        ],
        [['name', 'B']],
      ]
    );
  });
  test('what \\thanks says, wherever it is', () => {
    const { rest, notes } = takeThanks(
      nodes(
        'A\\thanks{One} {B\\thanks{Two}} \\textbf{C\\thanks{Three}}\\LaTeX\\IEEEcompsocitemizethanks{\\IEEEcompsocthanksitem Four \\IEEEcompsocthanksitem Five}'
      )
    );
    assert.deepStrictEqual(
      notes.map((n) => toLatex(n).trim()),
      ['One', 'Two', 'Three', 'Four', 'Five']
    );
    assert.doesNotMatch(toLatex(rest), /thanks/i);
  });
  test('running heads are in capitals, but for \\MakeLowercase', () => {
    assert.deepStrictEqual(
      runningHeads(
        nodes(
          '\\begin{document}\\markboth{Journal of \\LaTeX, Vol.~3}{{Li} \\MakeLowercase{\\textit{et al.}}: \\textbf{Tides}\\&}\\end{document}'
        )
      ),
      { left: 'JOURNAL OF LaTeX, VOL. 3', right: 'LI et al.: TIDES&' }
    );
    assert.deepStrictEqual(runningHeads([]), { left: '', right: '' });
  });
});
