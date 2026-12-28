import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { anonymityFindings } from './anonymity.ts';

const doc = (body: string, preamble = '') =>
  `\\documentclass{article}${preamble}\\begin{document}${body}\\end{document}`;
const codes = (source: string, reveals?: string[]) =>
  anonymityFindings(source, reveals && { hides: true, reveals }).map(
    (f) => `${f.severity} ${f.code}`
  );

describe('anonymityFindings', () => {
  test('names on the title page', () => {
    const author = '\\author{Ada Lovelace}';
    assert.deepStrictEqual(codes(doc('x', author)), [
      'error anonymous/authors',
    ]);
    assert.deepStrictEqual(codes(doc('x', '\\author{Anonymous Authors}')), []);
    assert.deepStrictEqual(codes(doc('x', '\\author{}')), []);
  });

  test('a venue’s style hides the names, unless told to print them', () => {
    const pre = (opt: string) => `\\usepackage${opt}{icml2027}\\author{Ada L}`;
    assert.deepStrictEqual(codes(doc('x', pre('')), ['accepted']), []);
    assert.deepStrictEqual(codes(doc('x', pre('[accepted]')), ['accepted']), [
      'error anonymous/style-option',
    ]);
    assert.deepStrictEqual(
      codes(doc('x', '\\iclrfinalcopy\\author{Ada L}'), ['iclrfinalcopy']),
      ['error anonymous/style-option']
    );
  });

  test('acknowledgements and grant numbers', () => {
    assert.deepStrictEqual(
      codes(doc('\\section*{Acknowledgments}We thank Bo.')),
      ['error anonymous/acknowledgements']
    );
    assert.deepStrictEqual(codes(doc('Supported by grant DP200100123 here.')), [
      'warning anonymous/grant',
    ]);
    assert.deepStrictEqual(codes(doc('We grant that 3 is odd.')), []);
  });

  test('earlier work in the first person, at its place in the source', () => {
    const source = doc('As in our previous work \\cite{a}, x.');
    const [f] = anonymityFindings(source);
    assert.strictEqual(f.code, 'anonymous/own-work');
    assert.strictEqual(
      source.slice(f.range!.start, f.range!.end),
      'our previous work'
    );
    assert.deepStrictEqual(
      codes(doc('We previously showed x. In our earlier paper, y.')),
      ['warning anonymous/own-work', 'warning anonymous/own-work']
    );
    assert.deepStrictEqual(codes(doc('Previous work showed x.')), []);
  });

  test('links to a person’s pages, but not to anonymous copies', () => {
    assert.deepStrictEqual(
      codes(
        doc(
          '\\url{https://github.com/ada/code} \\href{https://ada.github.io}{x}'
        )
      ),
      ['warning anonymous/link', 'warning anonymous/link']
    );
    assert.deepStrictEqual(
      codes(doc('\\url{https://anonymous.4open.science/r/x}')),
      []
    );
  });

  test('an author named in the text, but not in the third person’s citations', () => {
    const pre = '\\author{Ada Lovelace}';
    assert.deepStrictEqual(
      codes(doc('Notes by Lovelace. \\citet{lovelace1843}', pre)),
      ['error anonymous/authors', 'warning anonymous/name']
    );
  });

  test('comments don’t count: only the PDF is sent', () => {
    assert.deepStrictEqual(codes(doc('x % our previous work\n')), []);
  });
});
