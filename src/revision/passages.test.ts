import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDocument } from '../render/render-document.ts';
import { findPassage, proseLatex, revisedPassages } from './passages.ts';

const today = new Date(2026, 11, 28);
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const side = (source: string) => ({
  source,
  tree: renderDocument(source, { today, sources: true }).tree,
});
const passages = (a: string, b: string) =>
  revisedPassages(side(doc(a)), side(doc(b)));

describe('revisedPassages', () => {
  test('each changed paragraph, with its section', () => {
    const list = passages(
      '\\section{Methods}\nWe took ten samples of it.\n\nThis goes.\n\nThis stays.',
      '\\section{Methods}\nWe took 12 samples of it, 5\\% wet, with $x^2$.\n\nThis stays.\n\n\\section{End}\nAll new.'
    );
    assert.deepEqual(
      list.map((p) => [p.kind, p.where, p.old, p.text]),
      [
        [
          'changed',
          'Section 1, “Methods”',
          'We took ten samples of it.',
          'We took 12 samples of it, 5% wet, with $x^2$.',
        ],
        ['deleted', 'Section 1, “Methods”', 'This goes.', ''],
        ['added', 'Section 2, “End”', '', 'End'],
        ['added', 'Section 2, “End”', '', 'All new.'],
      ]
    );
    assert.equal(
      list[0].latex,
      'We took 12 samples of it, 5\\% wet, with $x^2$.'
    );
  });

  test('items are passages of their own; an equation is named', () => {
    const items = (s: string[]) =>
      `\\begin{itemize}${s.map((i) => `\\item ${i}`).join('\n')}\\end{itemize}`;
    const list = passages(items(['one', 'two']), items(['one']));
    assert.deepEqual(
      list.map((p) => [p.kind, p.old]),
      [['deleted', 'two']]
    );
    const equations = passages('a\n\\[x=1\\]', 'a\n\\[x=2\\]\n');
    assert.equal(equations.at(-1)?.text, '[equation]');
  });

  test('long unchanged stretches are cut from the excerpt', () => {
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const [p] = passages(`${long} old end.`, `${long} new end.`);
    assert.ok(p.latex.startsWith('\\ldots{} '), p.latex);
    assert.ok(p.latex.endsWith('new end.'));
    assert.ok(p.latex.split(' ').length < 40);
    assert.ok(p.text.startsWith('word0 '));
  });
});

test('findPassage finds it after small edits, by its old or new text', () => {
  const list = passages(
    'One old text here.\n\nTwo.',
    'One new text here.\n\nTwo.'
  );
  assert.equal(findPassage(list, { ...list[0] }), list[0]);
  assert.equal(findPassage(list, { old: list[0].old, text: 'x' }), list[0]);
  assert.equal(findPassage(list, { old: '', text: list[0].text }), list[0]);
  assert.equal(findPassage(list, { old: '', text: 'gone' }), null);
});

test('proseLatex escapes text and keeps formulas', () => {
  assert.equal(
    proseLatex('5% of $x_1$ costs $5 & more_'),
    '5\\% of $x_1$ costs \\$5 \\& more\\_'
  );
});
