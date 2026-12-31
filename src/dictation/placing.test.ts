import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeText } from './placing.ts';

/** The source with `text` put at the | in it. */
function put(marked: string, text: string, join = false): string {
  const caret = marked.indexOf('|');
  const source = marked.replace('|', '');
  const e = placeText(source, caret, text, join);
  return source.slice(0, e.start) + e.text + source.slice(e.end);
}

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('it gets the spaces it needs, and no others', () => {
  assert.equal(put(doc('It is.|'), 'So it is.'), doc('It is. So it is.'));
  assert.equal(put(doc('It is. |'), 'So it is.'), doc('It is. So it is.'));
  assert.equal(put(doc('|'), 'So.'), doc('So.'));
  assert.equal(put(doc('\\emph{|}'), 'so'), doc('\\emph{so}'));
  assert.equal(put(doc('a (|)'), 'so'), doc('a (so)'));
  assert.equal(put(doc('one |two'), 'and'), doc('one and two'));
  assert.equal(put(doc('one|, two'), 'more'), doc('one more, two'));
  assert.equal(put(doc('Odum|'), '’s work', true), doc("Odum's work"));
});

test('LaTeX’s own characters are written so that they show', () => {
  assert.equal(
    put(doc('|'), '5% of R&D, “said” #1'),
    doc("5\\% of R\\&D, ``said'' \\#1")
  );
});

test('a cursor outside the body stands for the end of the text', () => {
  const plain = doc('It is.').replace('\n\\end', '\n\n\\end');
  for (const marked of [`|${plain}`, `${plain}|`])
    assert.equal(
      put(marked, 'So.'),
      doc('It is.\n\nSo.').replace('\n\\end', '\n\n\\end')
    );
  assert.equal(
    put('|\\begin{document}Hi\\end{document}', 'So.'),
    '\\begin{document}Hi\n\nSo.\n\\end{document}'
  );
});

test('a document without a body is all text', () => {
  assert.equal(put('Some notes|', 'more'), 'Some notes more');
  assert.equal(put('|', 'more'), 'more');
});
