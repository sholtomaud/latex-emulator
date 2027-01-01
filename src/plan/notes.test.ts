import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { noteEdits, planLines } from './notes.ts';
import { planRows } from './plan.ts';
import { replaceText } from '../changes/changes.ts';

const doc = (body: string) => `\\begin{document}\n${body}\n\\end{document}\n`;
const note = (source: string, title: string) =>
  planRows(source, []).find((r) => r.title === title)!.note;

/** The body once the note on `title` is `text`, which the plan reads back. */
function write(body: string, title: string, text: string): string {
  const source = doc(body);
  const row = planRows(source, []).find((r) => r.title === title)!;
  const after = replaceText(
    source,
    noteEdits(source, row.heading!, row.noteLines!, text)
  );
  assert.equal(note(after, title), text.trim());
  return after.slice(doc('').indexOf('\n') + 1, -'\n\\end{document}\n'.length);
}

describe('notes on sections, kept in the LaTeX as comments (ADR 0087)', () => {
  test('read from under their section', () => {
    const src = doc(
      '\\section{A}\n% plan: Why.\n%%  Plan:  - nested\nText.\n% plan:\n% plan: End.\n\\section{B}\n% planning: no'
    );
    assert.equal(note(src, 'A'), 'Why.\n - nested\n\nEnd.');
    assert.equal(note(src, 'B'), '');
  });

  test('added under the heading and its label', () => {
    assert.equal(
      write('\\section{A}\nText.', 'A', 'One.\n\n- two'),
      '\\section{A}\n% plan: One.\n% plan:\n% plan: - two\nText.'
    );
    assert.equal(
      write('\\section{A}\n\\label{a}\n% limit: 9 words\nText.', 'A', 'x'),
      '\\section{A}\n\\label{a}\n% plan: x\n% limit: 9 words\nText.'
    );
  });

  test('never on a line with anything else', () => {
    assert.equal(
      write('\\section{A} Text.', 'A', 'x'),
      '\\section{A}\n% plan: x\n Text.'
    );
    assert.equal(
      write('\\section{A} % why\nText.', 'A', 'x'),
      '\\section{A} % why\n% plan: x\nText.'
    );
    assert.equal(
      write('\\section{A}  \nText.', 'A', 'x'),
      '\\section{A}  \n% plan: x\nText.'
    );
  });

  test('changed, lengthened, shortened and removed, a line at a time', () => {
    const body = '\\section{A}\n% plan: one\n% plan: two\nText.';
    assert.equal(
      write(body, 'A', 'one\n2\nthree'),
      '\\section{A}\n% plan: one\n% plan: 2\n% plan: three\nText.'
    );
    const source = doc(body);
    const lines = planLines(source);
    const heading = planRows(source, [])[0].heading!;
    assert.deepEqual(noteEdits(source, heading, lines, 'one\ntwo'), []);
    assert.equal(
      noteEdits(source, heading, lines, 'one\n2').length,
      1,
      'the line that stays isn’t touched'
    );
    assert.equal(write(body, 'A', 'two'), '\\section{A}\n% plan: two\nText.');
    assert.equal(write(body, 'A', ' \n'), '\\section{A}\nText.');
    assert.equal(
      write('\\section{A}\nText. % plan: one\nMore.', 'A', ''),
      '\\section{A}\nText.\nMore.'
    );
  });

  test('line ends of any kind stay in the comment', () => {
    assert.match(
      write('\\section{A}\nText.', 'A', 'a\nb'),
      /% plan: a\n% plan: b\nText/
    );
    const src = doc('\\section{A}\nText.');
    const { heading } = planRows(src, [])[0];
    const [e] = noteEdits(src, heading!, [], 'a\r\nb\rc\u2028d');
    assert.equal(e.text, '\n% plan: a\n% plan: b\n% plan: c\n% plan: d');
  });
});
