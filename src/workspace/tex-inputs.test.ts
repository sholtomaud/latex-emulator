import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { inlineInputs } from './tex-inputs.ts';

const files =
  (map: Record<string, string>) =>
  (path: string): string | null =>
    map[path] ?? null;

describe('inlineInputs', () => {
  test('replaces \\input{name} with name.tex, as TeX looks it up', () => {
    const r = inlineInputs(
      'A\n\\input{sections/intro}\nB\n',
      files({ 'sections/intro.tex': 'Intro text.\n' })
    );
    assert.equal(r.source, 'A\nIntro text.\nB\n');
    assert.deepEqual(r.inlined, ['sections/intro.tex']);
    assert.deepEqual(r.missing, []);
  });

  test('takes the name as written when it has its own extension', () => {
    const r = inlineInputs(
      '\\input{table.tex}\\input{data.txt}',
      files({ 'table.tex': 'T', 'data.txt': 'D' })
    );
    assert.equal(r.source, 'TD');
    assert.deepEqual(r.inlined, ['table.tex', 'data.txt']);
  });

  test('\\include starts and ends with \\clearpage, as LaTeX’s does', () => {
    const r = inlineInputs(
      '\\include{chap1}',
      files({ 'chap1.tex': 'Chapter.' })
    );
    assert.equal(r.source, '\\clearpage\nChapter.\n\\clearpage\n');
  });

  test('nested inputs are inlined too, relative to the project folder', () => {
    const r = inlineInputs(
      '\\input{a}',
      files({ 'a.tex': '[\\input{sub/b}]', 'sub/b.tex': 'b' })
    );
    assert.equal(r.source, '[b]');
    assert.deepEqual(r.inlined, ['a.tex', 'sub/b.tex']);
  });

  test('a file that inputs itself is left as it is, not looped', () => {
    const r = inlineInputs('\\input{a}', files({ 'a.tex': 'x\\input{a}' }));
    assert.equal(r.source, 'x\\input{a}');
    assert.deepEqual(r.inlined, ['a.tex']);
  });

  test('a missing file is kept and reported', () => {
    const r = inlineInputs('\\input{gone} \\include{gone}', files({}));
    assert.equal(r.source, '\\input{gone} \\include{gone}');
    assert.deepEqual(r.missing, ['gone.tex']);
  });

  test('commented-out inputs and escaped percent signs', () => {
    const r = inlineInputs(
      '% \\input{a}\n50\\% \\input{a}\n',
      files({ 'a.tex': 'A' })
    );
    assert.equal(r.source, '% \\input{a}\n50\\% A\n');
  });

  test('a last line that is a comment does not swallow the rest of the line', () => {
    const r = inlineInputs(
      '\\input{a} after',
      files({ 'a.tex': 'text % note' })
    );
    assert.equal(r.source, 'text % note\n after');
  });

  test('leaves \\inputencoding and other longer names alone', () => {
    const src = '\\inputencoding{utf8}\\includegraphics{x}\\includeonly{a}';
    assert.equal(inlineInputs(src, files({ 'x.tex': 'no' })).source, src);
  });

  test('ignores an \\input with a path that leaves the folder', () => {
    const r = inlineInputs(
      '\\input{../secret}',
      files({ '../secret.tex': 's' })
    );
    assert.equal(r.source, '\\input{../secret}');
    assert.deepEqual(r.missing, ['../secret.tex']);
  });
});
