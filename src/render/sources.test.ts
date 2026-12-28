import { describe, test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { renderDocument } from './render-document.ts';
import type { RenderOptions } from './render-document.ts';
import { serialize } from './hnode.ts';
import type { HChild } from './hnode.ts';
import {
  hasSource,
  mappedText,
  sourceAt,
  spanIn,
  textRanges,
  typesetSource,
} from './sources.ts';
import type { Run } from './sources.ts';

const today = new Date(2026, 11, 28);
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

/** Every piece of the page with a source: its text, and that source. */
function pieces(src: string, options: RenderOptions = {}) {
  const out: [string, string][] = [];
  const walk = (n: HChild) => {
    if (typeof n === 'string') return;
    if (n.range) {
      out.push([
        serialize(n).replace(/<[^>]*>/g, ''),
        src.slice(n.range.start, n.range.end),
      ]);
      return;
    }
    for (const r of n.runs ?? [])
      out.push([
        (n.children[0] as string).slice(r.at, r.at + r.length),
        src.slice(r.start, r.end),
      ]);
    n.children.forEach(walk);
  };
  walk(renderDocument(src, { today, sources: true, ...options }).tree);
  return out;
}

const has = (src: string, text: string, source: string) =>
  assert.ok(
    pieces(src).some(([t, s]) => t === text && s === source),
    `${JSON.stringify([text, source])} in ${JSON.stringify(pieces(src))}`
  );

describe('render tree sources', () => {
  test('text maps to its own source; ligatures and commands as a whole', () => {
    const src = doc('One --- two\\% of \\emph{three}~four.');
    has(src, 'three', 'three');
    has(src, '—', '---');
    has(src, '%', '\\%');
    has(src, 'four.', 'four.');
  });

  test('collapsed whitespace keeps the text after it in step', () => {
    has(doc('one\n   two'), 'two', 'two');
  });

  test('a line starting with spaces is trimmed, and still in step', () => {
    has(doc('a\n\n  b \\\\  c'), 'b', 'b');
    has(doc('a\n\n  b \\\\  c'), 'c', 'c');
  });

  test('math, figures, citations and references map as a whole', () => {
    const src = doc(
      'See \\cite{k} and \\ref{e} with $x^2$ in \\includegraphics{f}.\n\\begin{equation}y=1\\label{e}\\end{equation}\n\\begin{thebibliography}{1}\\bibitem{k} Known.\\end{thebibliography}'
    );
    has(src, '1', '\\ref{e}');
    has(src, '[1]', '\\cite{k}');
    has(src, 'x2', '$x^2$');
    has(src, 'f', '\\includegraphics{f}');
    has(src, 'y=1', 'y=1\\label{e}');
    has(src, 'Known.', 'Known.');
  });

  test('titles, headings, captions, cells, items and footnotes are mapped', () => {
    const src =
      '\\documentclass{article}\n\\title{Big}\\author{Ann}\n\\begin{document}\n\\maketitle\n\\section{Head}\n\\begin{table}\\caption{Cap}\\begin{tabular}{l}cell\\end{tabular}\\end{table}\n\\begin{itemize}\\item thing\\end{itemize}\nx\\footnote{note}\n\\end{document}';
    for (const word of ['Big', 'Ann', 'Head', 'Cap', 'cell', 'thing', 'note'])
      has(src, word, word);
  });

  test('code maps line by line, verbatim character by character', () => {
    const src = doc(
      '\\begin{verbatim}\nraw  text\n\\end{verbatim}\n\\verb|v|\n\\begin{lstlisting}[language=C]\nint a;\nint b;\n\\end{lstlisting}'
    );
    assert.ok(pieces(src).some(([t]) => t.includes('raw  text')));
    has(src, 'v', '\\verb|v|');
    has(src, 'inta;', 'int a;');
    has(src, 'intb;', 'int b;');
  });

  test('generated text claims no source: contents, bibliography, listing captions', () => {
    const src = doc(
      '\\tableofcontents\n\\section{Head}\n\\cite{k}\\bibliographystyle{plain}\\bibliography{refs}\n\\begin{lstlisting}[caption={Some \\emph{cap}}]\nx\n\\end{lstlisting}'
    );
    const found = pieces(src, {
      bibFiles: { refs: '@book{k, title={Deep Waters}, author={Doe, J}}' },
      bstStyles: {
        plain: fs.readFileSync('src/assets/bst/plain.bst', 'utf8'),
      },
    });
    assert.strictEqual(found.filter(([, s]) => s === 'Head').length, 1);
    assert.ok(!found.some(([t]) => t.includes('Deep')));
    for (const [, s] of found) assert.notStrictEqual(s, '');
  });

  test('recording sources never changes what is drawn', () => {
    for (const name of fs.readdirSync('fixtures')) {
      const file = `fixtures/${name}/input.tex`;
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf8');
      const plain = renderDocument(src, { today });
      const mapped = renderDocument(src, { today, sources: true });
      assert.strictEqual(serialize(mapped.tree), serialize(plain.tree), name);
      assert.deepStrictEqual(mapped.diagnostics, plain.diagnostics);
      assert.ok(!hasSource(plain.tree));
      assert.ok(hasSource(mapped.tree));
      // Runs stay inside the text and inside the source.
      const walk = (n: HChild) => {
        if (typeof n === 'string') return;
        for (const r of n.runs ?? []) {
          assert.ok(r.at + r.length <= (n.children[0] as string).length);
          assert.ok(r.start < r.end && r.end <= src.length);
        }
        n.children.forEach(walk);
      };
      walk(mapped.tree);
    }
  });
});

describe('sources', () => {
  // "ab—cd" from "ab---cd" at 10.
  const runs: Run[] = [
    { at: 0, length: 2, start: 10, end: 12 },
    { at: 2, length: 1, start: 12, end: 15 },
    { at: 3, length: 2, start: 15, end: 17 },
  ];

  test('typesetSource gives typesetText, with its runs', () => {
    assert.deepStrictEqual(typesetSource('ab---cd', 10), {
      text: 'ab—cd',
      runs,
    });
    assert.strictEqual(typesetSource("?`a''", 0).text, '¿a”');
    assert.deepStrictEqual(typesetSource('a--b', 0, { typewriter: true }), {
      text: 'a--b',
      runs: [{ at: 0, length: 4, start: 0, end: 4 }],
    });
  });

  test('textRanges finds the text of a source range', () => {
    assert.deepStrictEqual(textRanges(runs, 11, 16), [[1, 4]]);
    assert.deepStrictEqual(textRanges(runs, 13, 14), [[2, 3]]);
    assert.deepStrictEqual(textRanges(runs, 0, 10), []);
    assert.deepStrictEqual(textRanges(runs, 12, 12), []);
    // Text with no source between two runs is not claimed.
    const apart = [runs[0], { at: 5, length: 1, start: 12, end: 13 }];
    assert.deepStrictEqual(textRanges(apart, 10, 13), [
      [0, 2],
      [5, 6],
    ]);
  });

  test('sourceAt is the other way round', () => {
    assert.strictEqual(sourceAt(runs, 1), 11);
    assert.strictEqual(sourceAt(runs, 2), 12);
    assert.strictEqual(sourceAt(runs, 4), 16);
    assert.strictEqual(sourceAt(runs, 9), 17);
    assert.strictEqual(sourceAt([], 0), null);
  });

  test('spanIn finds the piece nearest a place: in it, or the last before it', () => {
    const spans = [
      { start: 10, end: 20 },
      { start: 30, end: 60 }, // a footnote's mark
      { start: 40, end: 50 }, // its text
      { start: 70, end: 80 },
    ];
    assert.strictEqual(spanIn(spans, 15), 0);
    assert.strictEqual(spanIn(spans, 45), 2);
    assert.strictEqual(spanIn(spans, 25), 0);
    assert.strictEqual(spanIn(spans, 65), 1);
    assert.strictEqual(spanIn(spans, 5), 0);
    assert.strictEqual(spanIn([], 5), null);
  });

  test('mappedText joins as plain text does', () => {
    const t = mappedText('ab', [{ at: 0, length: 2, start: 5, end: 7 }]);
    assert.strictEqual(serialize(t), 'ab');
  });
});
