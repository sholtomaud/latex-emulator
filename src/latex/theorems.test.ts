import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser/parser.ts';
import { newTheorems } from './theorems.ts';
import type { TheoremDef } from './theorems.ts';

const defs = (src: string, defined: Record<string, TheoremDef> = {}) =>
  newTheorems(parse(src).root.children, defined);

describe('newTheorems', () => {
  test('latex.ltx: a bold heading with no full stop, and italic text', () => {
    const { theorem } = defs('\\newtheorem{theorem}{Theorem}');
    assert.deepStrictEqual(
      { ...theorem, title: undefined },
      { title: undefined, counter: 'theorem', head: 'bf', body: 'it', end: '' }
    );
  });
  test('numbered within a section, and together with another', () => {
    const { theorem, lemma } = defs(
      '\\newtheorem{theorem}{Theorem}[section]\\newtheorem{lemma}[theorem]{Lemma}'
    );
    assert.deepStrictEqual(
      [theorem.counter, theorem.within],
      ['theorem', 'section']
    );
    assert.deepStrictEqual(
      [lemma.counter, lemma.within],
      ['theorem', 'section']
    );
  });
  test('a counter that isn’t a theorem’s, and one with no name', () => {
    const all = defs('\\newtheorem{fact}[figure]{Fact}\\newtheorem{}{X}');
    assert.deepStrictEqual(Object.keys(all), ['fact']);
    assert.strictEqual(all.fact.counter, 'figure');
  });
  test('amsthm: its styles, unnumbered ones, and proof', () => {
    const all = defs(
      '\\usepackage{amsthm}\\newtheorem{a}{A}\\theoremstyle{definition}\\newtheorem{b}{B}\\theoremstyle{remark}\\newtheorem*{c}{C}\\theoremstyle{odd}\\newtheorem{d}{D}'
    );
    assert.deepStrictEqual(
      Object.entries(all).map(([k, d]) => [
        k,
        d.head,
        d.body,
        d.skip,
        d.counter,
      ]),
      [
        ['proof', 'it', 'rm', 'proof', null],
        ['a', 'bf', 'it', 'plain', 'a'],
        ['b', 'bf', 'rm', 'plain', 'b'],
        ['c', 'it', 'rm', 'remark', null],
        ['d', 'bf', 'it', 'plain', 'd'],
      ]
    );
    assert.strictEqual(all.a.end, '.');
  });
  test('only the preamble’s count, and a class’s own proof stays', () => {
    const own: TheoremDef = {
      title: 'Proof',
      counter: null,
      head: 'it',
      body: 'rm',
      end: '.',
    };
    const all = defs(
      '\\usepackage{amsthm}\\begin{document}\\newtheorem{a}{A}\\end{document}',
      { proof: own }
    );
    assert.deepStrictEqual(all, { proof: own });
  });
});
