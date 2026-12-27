import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../latex/parser/parser.ts';
import { mathToMathML } from '../latex/math/mathml.ts';
import type { MathNode } from '../latex/ast/nodes.ts';
import { ommlContent } from './omml.ts';

/** TeX → OMML with the run properties and namespaces out of the way. */
function omml(tex: string, display = true): string {
  const node = parse(`$${tex}$`).root.children[0] as MathNode;
  return ommlContent([mathToMathML(node.children, { display }).math], {
    display,
  })
    .replace(/<w:rPr>.*?<\/w:rPr>/g, '')
    .replace(/<m:t xml:space="preserve">/g, '<m:t>')
    .replace(/<(\/?)m:/g, '<$1')
    .replace(/ m:val=/g, ' ');
}
const r = (t: string) => `<r><t>${t}</t></r>`;
const p = (t: string) => `<r><rPr><sty "p"/></rPr><t>${t}</t></r>`;

test('letters, numbers and operators are runs', () => {
  assert.equal(omml('a+1'), r('a') + r('+') + r('1'));
  assert.equal(omml('a<b'), r('a') + r('&lt;') + r('b'));
});

test('every run names the maths font, as Word needs', () => {
  const xml = ommlContent([{ tag: 'mi', attrs: {}, children: ['x'] }]);
  assert.match(xml, /<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/);
});

test('upright letters: \\mathrm, operators and mapped alphabets', () => {
  assert.equal(omml('\\mathrm{d}'), p('d'));
  assert.equal(omml('\\mathrm{max}'), p('max'));
  assert.equal(omml('\\mathbb{R}'), p('ℝ'));
  assert.equal(omml('\\bmod'), p(' mod '));
});

test('scripts', () => {
  assert.equal(
    omml('x^2'),
    `<sSup><e>${r('x')}</e><sup>${r('2')}</sup></sSup>`
  );
  assert.equal(
    omml('x_i'),
    `<sSub><e>${r('x')}</e><sub>${r('i')}</sub></sSub>`
  );
  assert.equal(
    omml('x_i^2'),
    `<sSubSup><e>${r('x')}</e><sub>${r('i')}</sub><sup>${r('2')}</sup></sSubSup>`
  );
});

test('an empty base is not left as Word’s dotted placeholder box', () => {
  assert.match(omml('{}^2'), /<e><r><t>\u200b<\/t><\/r><\/e>/);
});

test('fractions, binomials and roots', () => {
  assert.equal(
    omml('\\frac{a}{b}'),
    `<f><num>${r('a')}</num><den>${r('b')}</den></f>`
  );
  assert.equal(
    omml('\\binom{n}{k}'),
    `<d><dPr><begChr "("/><endChr ")"/></dPr><e><f><fPr><type "noBar"/></fPr><num>${r('n')}</num><den>${r('k')}</den></f></e></d>`
  );
  assert.equal(
    omml('\\sqrt{x}'),
    `<rad><radPr><degHide "1"/></radPr><deg/><e>${r('x')}</e></rad>`
  );
  assert.equal(
    omml('\\sqrt[3]{x}'),
    `<rad><deg>${r('3')}</deg><e>${r('x')}</e></rad>`
  );
});

test('\\left and \\right make a stretching delimiter, one side may be empty', () => {
  assert.equal(
    omml('\\left[x\\right)'),
    `<d><dPr><begChr "["/><endChr ")"/></dPr><e>${r('x')}</e></d>`
  );
  assert.equal(
    omml('\\left.x\\right|'),
    `<d><dPr><begChr ""/><endChr "|"/></dPr><e>${r('x')}</e></d>`
  );
  assert.equal(
    omml('\\left(a\\middle|b\\right)'),
    `<d><dPr><begChr "("/><sepChr "|"/><endChr ")"/></dPr><e>${r('a')}</e><e>${r('b')}</e></d>`
  );
});

test('typed brackets are a delimiter that does not grow', () => {
  const d = (inner: string) =>
    `<d><dPr><begChr "("/><endChr ")"/><grow "0"/></dPr><e>${inner}</e></d>`;
  assert.equal(omml('f(x)'), r('f') + d(r('x')));
  assert.equal(
    omml('(x)^2'),
    `<sSup><e>${d(r('x'))}</e><sup>${r('2')}</sup></sSup>`
  );
  // Without a partner it is just a character.
  assert.equal(omml('(x'), r('(') + r('x'));
  assert.equal(omml('x)'), r('x') + r(')'));
});

test('bars around something are a delimiter; one between is a character', () => {
  const d = `<d><dPr><begChr "|"/><endChr "|"/><grow "0"/></dPr><e>${r('x')}</e></d>`;
  assert.equal(omml('|x|'), d);
  assert.equal(omml('|x||x|'), d + d);
  assert.equal(
    omml('a+|x|^2'),
    `${r('a')}${r('+')}<sSup><e>${d}</e><sup>${r('2')}</sup></sSup>`
  );
  assert.match(omml('\\|x\\|'), /<begChr "‖"\/><endChr "‖"\/>/);
  assert.equal(omml('a|b'), r('a') + r('|') + r('b'));
  assert.equal(omml('|a'), r('|') + r('a'));
});

test('a relation at the start has something before it, for its space', () => {
  assert.equal(omml('=b'), r('\u200b') + r('=') + r('b'));
  assert.equal(omml('-b'), r('−') + r('b'));
});

test('sums and integrals are n-ary operators holding their operand', () => {
  assert.equal(
    omml('\\sum_{i}^{n} x_i = 1'),
    `<nary><naryPr><chr "∑"/><limLoc "undOvr"/></naryPr><sub>${r('i')}</sub><sup>${r('n')}</sup><e><sSub><e>${r('x')}</e><sub>${r('i')}</sub></sSub></e></nary>${r('=')}${r('1')}`
  );
  // In a line of text the limits sit beside the sign.
  assert.match(omml('\\sum_i x', false), /<limLoc "subSup"\/>/);
  assert.match(omml('\\sum\\limits_i x', false), /<limLoc "undOvr"\/>/);
  assert.match(
    omml('\\int f'),
    /<limLoc "subSup"\/><subHide "1"\/><supHide "1"\/>/
  );
  // Nothing after it: the operand is not left empty.
  assert.match(omml('\\int'), /<e><r><t>\u200b/);
  // Brackets keep what is inside them together.
  assert.match(omml('\\sum (a+b)'), /<e><d>.*<\/d><\/e><\/nary>$/);
});

test('functions take the argument after them', () => {
  const func = (name: string, arg: string) =>
    `<func><fName>${name}</fName><e>${arg}</e></func>`;
  assert.equal(omml('\\sin x'), func(p('sin'), r('x')));
  assert.equal(omml('\\log\\log n'), func(p('log'), func(p('log'), r('n'))));
  assert.match(omml('\\exp(x)y'), /^<func>.*<\/d><\/e><\/func>/);
  assert.equal(omml('\\sin'), p('sin'));
  assert.equal(omml('\\sin = 1'), p('sin') + r('=') + r('1'));
  assert.equal(
    omml('\\lim_{n} x'),
    func(`<limLow><e>${p('lim')}</e><lim>${r('n')}</lim></limLow>`, r('x'))
  );
  assert.match(omml('\\lim_{n} x', false), /<fName><sSub>/);
  // A name with a script is text, which every reader sets upright.
  assert.match(
    omml('\\sin^2 x'),
    /<fName><sSup><e><r><rPr><nor\/><\/rPr><t>sin</
  );
});

test('accents, bars and braces', () => {
  assert.equal(
    omml('\\hat{x}'),
    `<acc><accPr><chr "\u0302"/></accPr><e>${r('x')}</e></acc>`
  );
  assert.equal(
    omml('\\overline{x}'),
    `<bar><barPr><pos "top"/></barPr><e>${r('x')}</e></bar>`
  );
  assert.equal(
    omml('\\underline{x}'),
    `<bar><barPr><pos "bot"/></barPr><e>${r('x')}</e></bar>`
  );
  assert.equal(
    omml('\\overbrace{x}^{n}'),
    `<limUpp><e><groupChr><groupChrPr><chr "⏞"/><pos "top"/><vertJc "bot"/></groupChrPr><e>${r('x')}</e></groupChr></e><lim>${r('n')}</lim></limUpp>`
  );
  assert.match(
    omml('\\underbrace{x}'),
    /<chr "⏟"\/><pos "bot"\/><vertJc "top"/
  );
  assert.equal(
    omml('\\overset{a}{b}'),
    `<limUpp><e>${r('b')}</e><lim>${r('a')}</lim></limUpp>`
  );
  assert.match(omml('\\underset{a}{b}'), /^<limLow>/);
});

test('matrices and cases; short rows are filled', () => {
  const m = omml('\\begin{pmatrix}a&b\\\\c\\end{pmatrix}');
  assert.match(m, /^<d><dPr><begChr "\("\/><endChr "\)"\/><\/dPr><e><m>/);
  assert.match(m, /<plcHide "1"\/>/);
  assert.match(m, /<count "1"\/><mcJc "center"\/>/);
  assert.match(m, /<mr><e><r><t>c<\/t><\/r><\/e><e\/><\/mr><\/m>/);
  const cases = omml('\\begin{cases}a&b\\end{cases}');
  assert.match(cases, /<begChr "\{"\/><endChr ""\/>/);
  assert.match(cases, /<mcJc "left"\/>/);
});

test('aligned is an equation array, aligned at &', () => {
  assert.equal(
    omml('\\begin{aligned}a&=b\\\\&=c\\end{aligned}'),
    `<eqArr><e>${r('a')}${r('&amp;')}${r('\u200b')}${r('=')}${r('b')}</e><e>${r('&amp;')}${r('\u200b')}${r('=')}${r('c')}</e></eqArr>`
  );
});

test('text and spaces', () => {
  assert.match(omml('\\text{if }x'), /<rPr><nor\/><\/rPr><t>if\u00a0<\/t>/);
  assert.equal(omml('a\\quad b'), r('a') + p('\u2003') + r('b'));
  assert.equal(omml('a\\qquad b'), r('a') + p('\u2003\u2003') + r('b'));
  assert.equal(omml('a\\,b'), r('a') + p('\u2009') + r('b'));
  // A negative space has no character.
  assert.equal(omml('a\\!b'), r('a') + r('b'));
});

test('an unknown command shows its name, as in the preview', () => {
  assert.match(omml('\\foo'), /<nor\/><\/rPr><t>\\foo</);
});
