import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { articleGeometry, classOptions } from './article.ts';
import { applyGeometryPackage } from './geometry-package.ts';
import { analyzeDocument } from '../document/structure.ts';
import { parse } from '../parser/parser.ts';
import { geometryCss } from '../../render/document-css.ts';
import { renderDocument } from '../../render/render-document.ts';

function apply(cls: string, preamble: string) {
  const src = `\\documentclass[${cls}]{article}${preamble}\\begin{document}x\\end{document}`;
  const { root } = parse(src);
  const options = analyzeDocument(root).documentClass!.options;
  const base = articleGeometry(classOptions(options));
  return { base, src, ...applyGeometryPackage(base, root.children, options) };
}
const load = (options: string) => `\\usepackage[${options}]{geometry}`;

/**
 * \paperwidth, \paperheight, \textwidth, \textheight, \oddsidemargin,
 * \topmargin (+ \voffset), \headheight + \headsep and \footskip as
 * geometry.sty 5.9 logs them (`verbose`), in pdfTeX from TeX Live.
 */
const PDFLATEX: [cls: string, options: string, number[]][] = [
  ['', '', [614.295, 794.97, 430.005, 556.476, 19.875, -13.873, 37, 30]],
  ['11pt', 'margin=1in', [614.295, 794.97, 469.755, 650.43, 0, -37, 37, 30]],
  [
    '11pt,a4paper',
    'margin=2cm',
    [597.508, 845.047, 483.697, 731.236, -15.364, -52.364, 37, 30],
  ],
  [
    '11pt',
    'letterpaper,margin=0.5in',
    [614.295, 794.97, 542.025, 722.7, -36.135, -73.135, 37, 30],
  ],
  [
    '12pt',
    'a4paper,left=2cm,right=3cm,top=1cm',
    [597.508, 845.047, 455.244, 715.187, -15.364, -80.817, 37, 30],
  ],
  ['10pt', 'left=1in', [614.295, 794.97, 449.88, 556.476, 0, -13.873, 37, 30]],
  [
    '10pt',
    'left=1in,hmarginratio=1:2',
    [614.295, 794.97, 397.485, 556.476, 0, -13.873, 37, 30],
  ],
  [
    '10pt',
    'bmargin=2cm',
    [614.295, 794.97, 430.005, 642.667, 19.875, -13.873, 37, 30],
  ],
  [
    '11pt',
    'textwidth=6in,lines=40',
    [614.295, 794.97, 433.62, 541.4, 18.068, -7.842, 37, 30],
  ],
  [
    '11pt',
    'margin=1in,heightrounded',
    [614.295, 794.97, 469.755, 650.2, 0, -37, 37, 30],
  ],
  [
    '11pt',
    'margin=1in,includeheadfoot',
    [614.295, 794.97, 469.755, 583.43, 0, 0, 37, 30],
  ],
  [
    '11pt',
    'scale=0.8,centering',
    [614.295, 794.97, 491.438, 635.978, -10.841, -29.774, 37, 30],
  ],
  [
    '11pt',
    'a4paper,landscape,margin=2cm',
    [845.047, 597.508, 731.236, 483.697, -15.364, -52.364, 37, 30],
  ],
  [
    '11pt',
    'margin={1in,2in}',
    [614.295, 794.97, 469.755, 505.89, 0, 35.27, 37, 30],
  ],
  [
    '11pt',
    'total={6.5in,8.75in},top=1.2in,left=0.9in,includefoot',
    [614.295, 794.97, 469.755, 602.362, -7.227, -22.546, 37, 30],
  ],
  [
    '11pt',
    'papersize={6in,9in},margin=0.75in,footskip=20pt',
    [433.62, 650.43, 325.215, 542.025, -18.067, -55.067, 37, 20],
  ],
  [
    '11pt',
    'hdivide={2cm,*,3cm},vdivide={1in,8in,*}',
    [614.295, 794.97, 472.031, 578.16, -15.364, -37, 37, 30],
  ],
  [
    '11pt',
    'textheight=600pt,width=0.5\\paperwidth,voffset=-1cm,bindingoffset=1cm',
    [614.295, 794.97, 307.147, 600, 95.53, -31.282 - 28.453, 37, 30],
  ],
  [
    '11pt',
    'margin=1in,left=2in',
    [614.295, 794.97, 397.485, 650.43, 72.27, -37, 37, 30],
  ],
  [
    '11pt',
    'left=1in,width=5in,right=1in',
    [614.295, 794.97, 469.755, 556.476, 0, -13.873, 37, 30],
  ],
];

for (const [cls, options, expected] of PDFLATEX)
  test(`[${cls}] with geometry [${options}] is pdflatex's page`, () => {
    const { geometry: g, diagnostics } = apply(cls, load(options));
    const [pw, ph, tw, th, odd, top, head, foot] = expected;
    const near = (actual: number, want: number, what: string) =>
      assert.ok(Math.abs(actual - want) < 0.002, `${what}: ${actual}, ${want}`);
    near(g.paperWidth, pw, 'paperwidth');
    near(g.paperHeight, ph, 'paperheight');
    near(g.textWidth, tw, 'textwidth');
    near(g.textHeight, th, 'textheight');
    near(g.textLeft, 72.27 + odd, 'left');
    near(g.textTop, 72.27 + top + head, 'top');
    near(g.footskip, foot, 'footskip');
    assert.deepEqual(diagnostics, []);
  });

test('nohead and nofoot leave no room for them', () => {
  const { geometry: g } = apply(
    '11pt',
    load('nohead,nofoot,margin=1in,includeheadfoot')
  );
  assert.ok(Math.abs(g.textHeight - 650.43) < 0.002);
  assert.equal(g.footskip, 0);
});

test('without the package the geometry is the class’s own', () => {
  const { geometry, base, diagnostics } = apply('11pt', '');
  assert.equal(geometry, base);
  assert.deepEqual(diagnostics, []);
});

test('\\geometry{…} adds to the package’s options', () => {
  const { geometry: g } = apply(
    '11pt',
    `${load('margin=1in')}\\geometry{left=2in}`
  );
  assert.ok(Math.abs(g.textWidth - 397.485) < 0.002);
  assert.ok(Math.abs(g.textHeight - 650.43) < 0.002);
});

test('lengths can be fractions of the class’s page', () => {
  const { geometry: g, base } = apply(
    'a4paper',
    load('textwidth=.8\\paperwidth,textheight=\\textheight,left=2em')
  );
  assert.ok(Math.abs(g.textWidth - 0.8 * base.paperWidth) < 1e-3);
  assert.ok(Math.abs(g.textHeight - base.textHeight) < 1e-3);
  assert.ok(Math.abs(g.textLeft - 20) < 1e-3);
});

test('pass leaves the class’s page alone', () => {
  const { geometry, base } = apply('11pt', load('pass,margin=1in'));
  assert.deepEqual(geometry, base);
});

test('an option set to false is off, and drivers change nothing', () => {
  const { geometry: g, diagnostics } = apply(
    '11pt',
    load('margin=1in,includehead=false,landscape=false,pdftex,driver=auto')
  );
  assert.ok(Math.abs(g.textHeight - 650.43) < 0.002);
  assert.ok(g.paperHeight > g.paperWidth);
  assert.deepEqual(diagnostics, []);
});

test('what can’t be applied is reported where it is written', () => {
  const {
    diagnostics,
    src,
    geometry: g,
  } = apply(
    '11pt',
    load('margin=1in,twocolumn,left=wide,mrgin=2cm,hmarginratio=2')
  );
  assert.ok(Math.abs(g.textWidth - 469.755) < 0.002);
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.severity]),
    [
      ['syntax/geometry-option', 'warning'],
      ['syntax/geometry-option', 'warning'],
      ['syntax/geometry-option', 'warning'],
      ['syntax/geometry-option', 'warning'],
    ]
  );
  assert.match(diagnostics[0].message, /“twocolumn”/);
  assert.match(diagnostics[1].message, /“left=wide”/);
  assert.match(diagnostics[2].message, /“mrgin=2cm”/);
  assert.match(diagnostics[3].message, /“hmarginratio=2”/);
  assert.ok(
    src.slice(diagnostics[0].range.start).startsWith('\\usepackage[margin')
  );
});

test('margins that leave no room for text are an error, not a blank page', () => {
  const { diagnostics, geometry, base } = apply('11pt', load('margin=5in'));
  assert.equal(geometry, base);
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.severity]),
    [['syntax/geometry-page', 'error']]
  );
});

test('\\geometry is a known command, and the whole document uses its page', () => {
  const { diagnostics, geometry, tree } = renderDocument(
    '\\documentclass[11pt]{article}\\usepackage{geometry}\\geometry{margin=1in}\\begin{document}Hi\\end{document}'
  );
  assert.deepEqual(diagnostics, []);
  assert.ok(Math.abs(geometry.textWidth - 469.755) < 0.002);
  assert.doesNotMatch(JSON.stringify(tree), /margin=/);
});

describe('\\pagestyle', () => {
  const css = (preamble: string, body = 'Hi') => {
    const r = renderDocument(
      `\\documentclass{article}${preamble}\\begin{document}${body}\\end{document}`
    );
    return { css: geometryCss(r.geometry), ...r };
  };
  test('empty leaves out the page number, and nothing else changes', () => {
    const usual = css('');
    const empty = css('\\pagestyle{empty}');
    assert.match(usual.css, /counter\(page\)/);
    assert.doesNotMatch(empty.css, /counter\(page\)/);
    assert.equal(
      empty.css,
      usual.css.replace(/  @bottom-center \{[^}]*\}\n/, '')
    );
    assert.deepEqual(empty.diagnostics, []);
  });
  test('it works in the body too, and prints nothing there', () => {
    const { css: made, tree } = css('', '\\pagestyle{empty}Hi');
    assert.doesNotMatch(made, /counter\(page\)/);
    assert.doesNotMatch(JSON.stringify(tree), /empty/);
  });
  test('plain is the usual one, and others are reported', () => {
    assert.equal(css('\\pagestyle{plain}').css, css('').css);
    const { diagnostics } = css('\\pagestyle{fancy}');
    assert.deepEqual(
      diagnostics.map((d) => [d.code, d.severity]),
      [['syntax/page-style', 'warning']]
    );
  });
});
