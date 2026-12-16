import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { missingPackage } from './missing-package.ts';
import { applyFix, check, covered } from '../test-helpers.ts';

const doc = (preamble: string, body: string) =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}`;

describe('lint/missing-package', () => {
  test('\\includegraphics without graphicx: add it after the last \\usepackage', () => {
    const src = doc(
      '\\usepackage{amsmath}\n',
      '\\includegraphics{a}\\includegraphics{b}'
    );
    const ds = check(missingPackage, src);
    assert.deepEqual(covered(src, ds), ['\\includegraphics']);
    assert.equal(
      ds[0].message,
      '\\includegraphics needs the graphicx package. Add \\usepackage{graphicx} to the preamble, or pdflatex stops with “Undefined control sequence”.'
    );
    assert.equal(ds[0].fixes?.[0].title, 'Add \\usepackage{graphicx}');
    assert.equal(
      applyFix(src, ds[0]),
      doc(
        '\\usepackage{amsmath}\n\\usepackage{graphicx}\n',
        '\\includegraphics{a}\\includegraphics{b}'
      )
    );
  });

  test('with no \\usepackage, it goes after \\documentclass', () => {
    const src = doc('', '\\toprule');
    assert.equal(
      applyFix(src, check(missingPackage, src)[0]),
      doc('\\usepackage{booktabs}\n', '\\toprule')
    );
  });

  test('environments and maths commands too', () => {
    const src = doc(
      '',
      '\\begin{lstlisting}\nx\n\\end{lstlisting}\n\\begin{align}a\\end{align}\n$\\mathbb{R}$'
    );
    assert.deepEqual(
      check(missingPackage, src).map((d) => d.message.split(' ')[0]),
      ['lstlisting', 'align', '\\mathbb']
    );
  });

  test('a loaded package, or one that provides it, passes', () => {
    for (const [pre, body] of [
      ['\\usepackage{graphicx}\n', '\\includegraphics{a}'],
      ['\\usepackage{graphics}\n', '\\includegraphics{a}'],
      ['\\usepackage{amsmath,booktabs}\n', '\\toprule\\eqref{x}'],
      ['\\usepackage{amsfonts}\n', '$\\mathbb{R}$'],
      ['\\usepackage{natbib}\n', '\\citep{x}'],
    ])
      assert.deepEqual(check(missingPackage, doc(pre, body)), [], body);
  });

  test('elsarticle loads natbib itself', () => {
    const src =
      '\\documentclass{elsarticle}\\begin{document}\\citep{x}\\end{document}';
    assert.deepEqual(check(missingPackage, src), []);
  });

  test('a fragment with no \\documentclass is not checked', () => {
    assert.deepEqual(check(missingPackage, '\\includegraphics{a}'), []);
  });
});
