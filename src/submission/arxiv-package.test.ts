import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildArxivPackage, buildVenuePackage } from './arxiv-package.ts';
import type { ArxivInput } from './arxiv-package.ts';

const bst = (name: string) =>
  readFileSync(`src/assets/bst/${name}.bst`, 'utf8');
const BST = { plain: bst('plain'), plainnat: bst('plainnat') };
const png = readFileSync('fixtures/figure-basic/images/plot.png');
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

const paper = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;

const build = (source: string, input: Partial<ArxivInput> = {}) =>
  buildArxivPackage({
    name: 'My Paper',
    source,
    bibFiles: {},
    images: [],
    bstStyles: BST,
    ...input,
  });
const paths = (p: ReturnType<typeof build>) => p.files.map((f) => f.path);
const file = (p: ReturnType<typeof build>, path: string) =>
  decode(p.files.find((f) => f.path === path)!.bytes);

const LIBRARY = [
  '@book{odum, author={Odum, Howard}, title={Energy}, publisher={Wiley}, year={1996}, note={}}',
  '@book{knuth, author={Knuth, Donald}, title={TeX}, publisher={AW}, year={1984}}',
].join('\n\n');

describe('buildArxivPackage', () => {
  test('the .tex at the root, unchanged, with a 00README.json naming it', () => {
    const source = paper('Hello.');
    const p = build(source);
    assert.strictEqual(p.fileName, 'my-paper-arxiv.zip');
    assert.deepStrictEqual(paths(p), ['my-paper.tex', '00README.json']);
    assert.strictEqual(file(p, 'my-paper.tex'), source);
    assert.deepStrictEqual(JSON.parse(file(p, '00README.json')), {
      spec_version: 1,
      process: { compiler: 'pdflatex' },
      sources: [{ filename: 'my-paper.tex', usage: 'toplevel' }],
    });
  });

  test('the bibliography as a .bbl named after the .tex, without the .bib', () => {
    const p = build(
      paper(
        'See \\cite{odum}.\n\\bibliographystyle{plain}\n\\bibliography{refs}'
      ),
      { bibFiles: { refs: LIBRARY } }
    );
    assert.deepStrictEqual(paths(p), [
      'my-paper.tex',
      'my-paper.bbl',
      '00README.json',
    ]);
    const bbl = file(p, 'my-paper.bbl');
    assert.match(bbl, /^\\begin\{thebibliography\}\{1\}/);
    assert.match(bbl, /\\bibitem\{odum\}/);
    assert.doesNotMatch(bbl, /knuth/i);
    assert.strictEqual(p.bibliography, 'bbl');
  });

  test('entries from every listed .bib file go into the one .bbl', () => {
    const p = build(
      paper(
        '\\cite{a,b}\\bibliographystyle{plain}\\bibliography{one,two.bib,gone}'
      ),
      {
        bibFiles: {
          one: '@misc{a, title={First}}',
          two: '@misc{b, title={Second}}',
        },
      }
    );
    const bbl = file(p, 'my-paper.bbl');
    assert.match(bbl, /\\bibitem\{a\}/);
    assert.match(bbl, /\\bibitem\{b\}/);
  });

  test('a style the app lacks: the cited .bib entries go instead, for arXiv to run bibtex', () => {
    const p = build(
      paper(
        '\\cite{odum}\\bibliographystyle{IEEEtran}\\bibliography{refs,gone}'
      ),
      { bibFiles: { refs: LIBRARY } }
    );
    assert.deepStrictEqual(paths(p), [
      'my-paper.tex',
      'refs.bib',
      '00README.json',
    ]);
    assert.doesNotMatch(file(p, 'refs.bib'), /knuth/);
    assert.strictEqual(p.bibliography, 'bib');
  });

  test('no .bbl when none of the listed .bib files is in the library', () => {
    const p = build(
      paper('\\cite{odum}\\bibliographystyle{plain}\\bibliography{gone}')
    );
    assert.deepStrictEqual(paths(p), ['my-paper.tex', '00README.json']);
    assert.strictEqual(p.bibliography, 'none');
  });

  test('a hand-written thebibliography needs nothing beside the .tex', () => {
    const p = build(
      paper(
        '\\cite{a}\\begin{thebibliography}{1}\\bibitem{a} A.\\end{thebibliography}'
      )
    );
    assert.deepStrictEqual(paths(p), ['my-paper.tex', '00README.json']);
  });

  test('only the figures the document uses, at the names it uses', () => {
    const p = build(
      paper(
        '\\includegraphics{energy}\\includegraphics{b.png}',
        '\\usepackage{graphicx}\\graphicspath{{plots/}}\n'
      ),
      {
        images: [
          { name: 'plots/energy.png', bytes: png },
          { name: 'unused.png', bytes: png },
          { name: 'b.png', bytes: png },
        ],
      }
    );
    assert.deepStrictEqual(paths(p), [
      'my-paper.tex',
      'b.png',
      'plots/energy.png',
      '00README.json',
    ]);
    assert.deepStrictEqual(p.unusedImages, ['unused.png']);
  });
});

describe('buildVenuePackage', () => {
  const input = {
    name: 'My Paper',
    source: paper('Hello.'),
    bibFiles: {},
    images: [],
    bstStyles: BST,
  };
  test('named for the venue, without arXiv’s 00README.json', () => {
    const p = buildVenuePackage(input, 'icml-2027');
    assert.strictEqual(p.fileName, 'my-paper-icml-2027.zip');
    assert.deepStrictEqual(paths(p), ['my-paper.tex']);
  });
  test('highlights in a file of their own', () => {
    const p = buildVenuePackage(input, 'elsevier', ['One', 'Two']);
    assert.deepStrictEqual(paths(p), ['my-paper.tex', 'Highlights.txt']);
    assert.strictEqual(file(p, 'Highlights.txt'), '• One\n• Two\n');
  });
});
