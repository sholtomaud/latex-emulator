import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { graphicContextAt } from './graphic-context.ts';

const at = (marked: string) => {
  const offset = marked.indexOf('|');
  const text = marked.replace('|', '');
  const ctx = graphicContextAt(text, offset);
  return ctx && [ctx.prefix, text.slice(ctx.replace.start, ctx.replace.end)];
};

describe('graphicContextAt', () => {
  test('in \\includegraphics’ file name, closed or still being typed', () => {
    assert.deepEqual(at('\\includegraphics{|'), ['', '']);
    assert.deepEqual(at('\\includegraphics{|}'), ['', '']);
    assert.deepEqual(at('\\includegraphics[width=2cm]{figs/le|vels} x'), [
      'figs/le',
      'figs/levels',
    ]);
    assert.deepEqual(
      at('\\begin{figure}\\centering\\includegraphics{a|}\\end{figure}'),
      ['a', 'a']
    );
  });

  test('an unclosed name ends at its line, not at the paragraph’s end', () => {
    assert.deepEqual(at('\\includegraphics{le|\nMore text.'), ['le', 'le']);
  });

  test('not in its options, nor in another command', () => {
    assert.equal(at('\\includegraphics[wi|]{a}'), null);
    assert.equal(at('\\includegraphics{a}|'), null);
    assert.equal(at('\\cite{a|}'), null);
    assert.equal(at('te|xt'), null);
  });
});
