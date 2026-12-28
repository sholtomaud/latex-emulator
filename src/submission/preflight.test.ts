import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preflight, summary } from './preflight.ts';
import { counts } from './finding.ts';
import type { ArxivInput } from './arxiv-package.ts';

const BST = {
  plain: readFileSync('src/assets/bst/plain.bst', 'utf8'),
  plainnat: readFileSync('src/assets/bst/plainnat.bst', 'utf8'),
};
const png = new Uint8Array(
  readFileSync('fixtures/figure-basic/images/plot.png')
);

/** A PNG header that says it is this many pixels. */
function pngOf(width: number, height: number): Uint8Array {
  const bytes = png.slice();
  const v = new DataView(bytes.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return bytes;
}

const ABSTRACT = '\\begin{abstract}Short.\\end{abstract}\n';
const paper = (body: string, preamble = '', cls = '{article}') =>
  `\\documentclass${cls}\n${preamble}\\begin{document}\n${ABSTRACT}${body}\n\\end{document}\n`;
const check = (source: string, input: Partial<ArxivInput> = {}) =>
  preflight({
    name: 'My Paper',
    source,
    bibFiles: {},
    images: [],
    bstStyles: BST,
    ...input,
  });
const codes = (source: string, input: Partial<ArxivInput> = {}) =>
  check(source, input).map((f) => `${f.severity} ${f.code}`);

describe('preflight', () => {
  test('a plain document with an abstract has nothing to report', () => {
    assert.deepStrictEqual(check(paper('Hello.')), []);
  });

  test('syntax errors stop pdflatex, and point at the source', () => {
    const source = paper('\\begin{itemize}\\item a');
    const found = check(source).filter((f) => f.severity === 'error');
    assert.ok(found.length > 0);
    assert.match(found[0].code, /^syntax\//);
    assert.ok(found[0].range);
  });

  test('no \\documentclass', () => {
    assert.ok(
      codes('Just some text.').includes('error arxiv/no-documentclass')
    );
  });

  test('a figure that is not in Images', () => {
    assert.deepStrictEqual(
      codes(paper('\\includegraphics{gone}', '\\usepackage{graphicx}\n')),
      ['error ref/missing-image']
    );
  });

  test('citations and references that would print as ?', () => {
    assert.deepStrictEqual(
      codes(
        paper(
          '\\cite{nope} \\ref{no}\\bibliographystyle{plain}\\bibliography{refs}'
        ),
        { bibFiles: { refs: '@misc{a, title={A}}' } }
      ).sort(),
      ['warning ref/undefined-citation', 'warning ref/undefined-reference']
    );
  });

  test('a listed .bib file the library lacks', () => {
    assert.ok(
      codes(
        paper('\\cite{a}\\bibliographystyle{plain}\\bibliography{gone}')
      ).includes('error ref/missing-bib-file')
    );
  });

  test('a bibliography style the app lacks: arXiv runs bibtex itself', () => {
    const found = check(
      paper('\\cite{a}\\bibliographystyle{IEEEtran}\\bibliography{refs}'),
      { bibFiles: { refs: '@misc{a, title={A}}' } }
    );
    assert.deepStrictEqual(
      found.map((f) => `${f.severity} ${f.code}`),
      ['warning arxiv/no-bbl']
    );
    assert.match(found[0].message, /IEEEtran/);
  });

  test('\\bibliography without a \\bibliographystyle', () => {
    const got = codes(paper('\\cite{a}\\bibliography{refs}'), {
      bibFiles: { refs: '@misc{a, title={A}}' },
    });
    assert.ok(got.includes('error arxiv/no-bibliography-style'));
  });

  test('notes about the emulator’s own preview are left out', () => {
    assert.deepStrictEqual(
      codes(paper('\\tableofcontents\\section{A}\\label{a} \\pageref{a}')),
      []
    );
  });

  test('file names arXiv refuses', () => {
    const graphicx = '\\usepackage{graphicx}\n';
    for (const name of ['my plot.png', 'a(1).png', 'é.png', '.hidden.png']) {
      const found = check(paper(`\\includegraphics{${name}}`, graphicx), {
        images: [{ name, bytes: png }],
      });
      assert.deepStrictEqual(
        found.map((f) => f.code),
        ['arxiv/file-name'],
        name
      );
      assert.strictEqual(found[0].severity, 'error');
      assert.ok(found[0].message.includes(name));
      assert.ok(found[0].range);
    }
    assert.deepStrictEqual(
      codes(paper('\\includegraphics{figs/a_b+c-d,e=1.png}', graphicx), {
        images: [{ name: 'figs/a_b+c-d,e=1.png', bytes: png }],
      }),
      []
    );
  });

  test('an unused image is not in the package, so its name is not checked', () => {
    assert.deepStrictEqual(
      codes(paper('Hello.'), { images: [{ name: 'my plot.png', bytes: png }] }),
      []
    );
  });

  test('an image over 34 megapixels', () => {
    const at = (w: number, h: number) =>
      codes(paper('\\includegraphics{p.png}', '\\usepackage{graphicx}\n'), {
        images: [{ name: 'p.png', bytes: pngOf(w, h) }],
      });
    assert.deepStrictEqual(at(7000, 5000), ['warning arxiv/large-image']);
    assert.deepStrictEqual(at(6800, 5000), []);
  });

  test('a figure file pdflatex cannot read', () => {
    assert.deepStrictEqual(
      codes(paper('\\includegraphics{p.png}', '\\usepackage{graphicx}\n'), {
        images: [{ name: 'p.png', bytes: new Uint8Array([1, 2, 3]) }],
      }),
      ['error arxiv/unreadable-image']
    );
  });

  test('\\input and \\include: the package holds one .tex', () => {
    assert.deepStrictEqual(
      codes(paper('\\input{intro} \\include{two}')).filter((c) =>
        c.includes('arxiv/')
      ),
      ['error arxiv/other-files', 'error arxiv/other-files']
    );
  });

  test('biblatex, and packages that need another compiler or a shell', () => {
    assert.deepStrictEqual(codes(paper('x', '\\usepackage{biblatex}\n')), [
      'error arxiv/biblatex',
    ]);
    assert.deepStrictEqual(codes(paper('x', '\\usepackage{fontspec}\n')), [
      'error arxiv/other-compiler',
    ]);
    assert.deepStrictEqual(codes(paper('x', '\\usepackage{minted}\n')), [
      'error arxiv/shell-escape',
    ]);
    assert.deepStrictEqual(codes(paper('x', '\\usepackage{psfig}\n')), [
      'error arxiv/psfig',
    ]);
  });

  test('a class or package that may not be in TeX Live', () => {
    const found = check(
      paper('x', '\\usepackage{amsmath,neurips_2026}\n', '{mylab}')
    );
    assert.deepStrictEqual(
      found.map((f) => `${f.severity} ${f.code}`),
      ['info arxiv/check-packages']
    );
    assert.match(found[0].message, /mylab\.cls, neurips_2026\.sty/);
    assert.doesNotMatch(found[0].message, /amsmath/);
  });

  test('a date that changes whenever arXiv rebuilds the paper', () => {
    const today = 'warning arxiv/today';
    const title = '\\title{A}\\author{B}';
    assert.deepStrictEqual(codes(paper('\\maketitle', title)), [today]);
    assert.deepStrictEqual(
      codes(paper('\\maketitle', `${title}\\date{\\today}`)),
      [today]
    );
    assert.deepStrictEqual(
      codes(paper('\\maketitle', `${title}\\date{May 2026}`)),
      []
    );
    assert.deepStrictEqual(codes(paper('\\maketitle', `${title}\\date{}`)), []);
    assert.deepStrictEqual(codes(paper('Written \\today.')), [today]);
  });

  test('referee (double-spaced) layouts', () => {
    assert.deepStrictEqual(codes(paper('x', '', '[review]{elsarticle}')), [
      'warning arxiv/double-spaced',
    ]);
    assert.deepStrictEqual(
      codes(paper('x', '\\usepackage{setspace}\\doublespacing\n')),
      ['warning arxiv/double-spaced']
    );
  });

  test('the abstract: required on the form, at most 1,920 characters', () => {
    const doc = (abstract: string) =>
      `\\documentclass{article}\\begin{document}${abstract}x\\end{document}`;
    assert.deepStrictEqual(codes(doc('')), ['info arxiv/no-abstract']);
    const of = (n: number) =>
      doc(`\\begin{abstract}\n${'a'.repeat(n)}\n\\end{abstract}`);
    assert.deepStrictEqual(codes(of(1920)), []);
    const long = check(of(1921));
    assert.deepStrictEqual(
      long.map((f) => `${f.severity} ${f.code}`),
      ['error arxiv/long-abstract']
    );
    assert.match(long[0].message, /1,921/);
  });

  test('comments would be public', () => {
    const found = check(paper('a % Reviewer 2 is wrong\n% TODO\n%\nb'));
    assert.deepStrictEqual(
      found.map((f) => `${f.severity} ${f.code}`),
      ['info arxiv/comments']
    );
    assert.match(found[0].message, /2 comments/);
  });

  test('errors first, then warnings, then notes', () => {
    const got = check(
      paper('\\today % note\n\\input{a}', '\\usepackage{biblatex}\n')
    ).map((f) => f.severity);
    assert.deepStrictEqual(
      got,
      [...got].sort(
        (a, b) =>
          ['error', 'warning', 'info'].indexOf(a) -
          ['error', 'warning', 'info'].indexOf(b)
      )
    );
  });
});

describe('summary', () => {
  const of = (...severities: ('error' | 'warning' | 'info')[]) =>
    summary(
      severities.map((severity) => ({ severity, code: '', message: '' }))
    );
  test('says whether it is ready', () => {
    assert.strictEqual(of(), 'Ready for arXiv: no problems found.');
    assert.strictEqual(of('info'), 'Ready for arXiv: no problems found.');
    assert.strictEqual(
      of('warning'),
      'No blocking problems. 1 thing to check first.'
    );
    assert.strictEqual(
      of('error', 'error', 'warning', 'warning'),
      '2 problems to fix before you submit, and 2 things to check.'
    );
    assert.strictEqual(of('error'), '1 problem to fix before you submit.');
  });

  test('names the venue, and counts each kind', () => {
    assert.strictEqual(
      summary([], 'ICML 2027'),
      'Ready for ICML 2027: no problems found.'
    );
    const f = { code: '', message: '' };
    assert.strictEqual(
      counts([
        { ...f, severity: 'error' },
        { ...f, severity: 'info' },
      ]),
      '1 to fix, 0 to check, 1 note'
    );
  });
});
