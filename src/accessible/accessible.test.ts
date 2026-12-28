import { describe as suite, test } from 'node:test';
import assert from 'node:assert/strict';
import { imageInfo } from '../images/header.ts';
import { serialize } from '../render/hnode.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { renderDocument } from '../render/render-document.ts';
import { accessChecks } from './checks.ts';
import { contrastRatio, faintColours } from './contrast.ts';
import { accessibleHtml } from './html.ts';
import { mathText } from './math-text.ts';
import { codeText, describe } from './semantics.ts';

const png = imageInfo(
  Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    ),
    (c) => c.charCodeAt(0)
  )
)!;
const render = (body: string, preamble = '') =>
  renderDocument(
    `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}`,
    { sources: true, images: { 'plot.png': { url: 'plot.png', info: png } } }
  ).tree;
const html = (body: string, preamble = '') =>
  accessibleHtml({
    tree: render(body, preamble),
    title: 'T <1>',
    lang: 'en',
    images: { 'plot.png': 'data:image/png;base64,AA' },
  })
    .split('<main>')[1]
    .split('</main>')[0];
const find = (el: HChild, tag: string): HElement[] =>
  typeof el === 'string'
    ? []
    : [
        ...(el.tag === tag ? [el] : []),
        ...el.children.flatMap((c) => find(c, tag)),
      ];

test('formulas in one line of text', () => {
  const say = (tex: string) => mathText(find(render(`$${tex}$`), 'math')[0]);
  const cases: [string, string][] = [
    ['a+b', 'a + b'],
    ['\\frac{a+b}{2}', '(a + b)/2'],
    ['x_i^2', 'x_i^2'],
    ['x^{n+1}', 'x^(n + 1)'],
    ["f'", 'f′'],
    ['\\sqrt{2}', '√2'],
    ['\\sqrt[3]{x}', 'root 3 of x'],
    ['\\hat{x}', 'x hat'],
    ['\\binom nk', '(n over k)'],
    ['\\sum_{k=1}^n k', '∑_(k = 1)^n k'],
    ['\\lim_{x\\to0}x', 'lim_(x → 0) x'],
    ['\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '(a, b; c, d)'],
    ['\\text{if }x\\leq y', 'if x ≤ y'],
  ];
  for (const [tex, text] of cases) assert.equal(say(tex), text, tex);
});

suite('what assistive technology is told', () => {
  const said = (body: string, preamble = '') =>
    serialize(describe(render(body, preamble)));

  test('the title and the abstract are headings', () => {
    const out = said(
      '\\maketitle\\begin{abstract}A.\\end{abstract}',
      '\\title{T}\\author{A}\\date{D}'
    );
    assert.match(out, /class="title" role="heading" aria-level="1"/);
    assert.match(out, /class="abstract-title" role="heading" aria-level="2"/);
  });

  test('a table’s header cells; its lines are hidden', () => {
    const out = said(
      '\\begin{tabular}{l|r}\\hline N & C\\\\\\hline a & 1\\\\b & 2\\end{tabular}'
    );
    assert.equal(out.match(/role="columnheader"/g)?.length, 2);
    assert.match(out, /<tr class="hline" aria-hidden="true">/);
    assert.match(out, /<td class="vrule" aria-hidden="true">/);
    assert.doesNotMatch(
      said('\\begin{tabular}{l}a\\\\b\\\\\\hline\\end{tabular}'),
      /columnheader/
    );
  });

  test('pictures: what alt={…} says, else the name', () => {
    assert.match(
      said('\\includegraphics[alt={50\\% of~all}]{plot}'),
      / alt="50% of all" .* data-name="plot\.png"/
    );
    assert.match(said('\\includegraphics{plot}'), /alt="plot\.png"/);
    assert.match(
      said('\\includegraphics[alt={A map}]{gone}'),
      /role="img" aria-label="A map"/
    );
  });

  test('code keeps its spaces, without its line numbers', () => {
    const tree = render(
      '\\begin{lstlisting}[numbers=left]\nif a:\n    b\n\\end{lstlisting}'
    );
    const code = find(tree, 'div').find((d) =>
      d.attrs.class.includes('lst-code')
    )!;
    assert.equal(codeText(code), 'if a:\n    b');
    assert.match(serialize(describe(code)), /data-label="if a:/);
    assert.match(said('\\lstinline|a b|'), /data-label="a b"/);
    assert.match(said('\\lstinline|a  b|'), /data-label="a {2}b"/);
  });

  test('nothing drawn changes', () => {
    const tree = render('\\section{A}\\tableofcontents\nB\\footnote{C} $x$.');
    const bare = (s: string) =>
      s.replace(/ (role|aria-[a-z]+|data-label|data-name)="[^"]*"/g, '');
    assert.equal(bare(serialize(describe(tree))), serialize(tree));
  });
});

suite('the web page', () => {
  test('is a whole document that asks for nothing', () => {
    const page = accessibleHtml({
      tree: render('Hi.'),
      title: 'T <1>',
      lang: 'en',
      images: {},
    });
    assert.match(page, /^<!doctype html>\n<html lang="en">/);
    assert.match(page, /<title>T &lt;1&gt;<\/title>/);
    assert.match(page, /default-src 'none'/);
    assert.doesNotMatch(page, /<script|https?:/);
  });

  test('text is escaped', () =>
    assert.equal(
      html('a \\& <b onclick="x">'),
      '<p>a &amp; &lt;b onclick=&quot;x&quot;&gt;</p>'
    ));

  test('headings, contents and footnotes are linked', () => {
    const out = html(
      '\\tableofcontents\n\\section{One}\nA\\footnote{B.}\n\\subsection{Two}'
    );
    assert.match(out, /<a href="#section-2">1 One<\/a>/);
    assert.match(out, /<h2 id="section-2">1 One<\/h2>/);
    assert.match(out, /<h3 id="section-3">1\.1 Two<\/h3>/);
    assert.match(out, /<a id="ref-1" href="#note-1" role="doc-noteref"/);
    assert.match(out, /<p id="note-1"><a href="#ref-1"[^>]*>1<\/a> B\.<\/p>/);
  });

  test('lists', () => {
    assert.equal(
      html('\\begin{itemize}\\item A\\item B\\end{itemize}'),
      '<ul><li><p>A</p></li><li><p>B</p></li></ul>'
    );
    assert.equal(
      html(
        '\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}'
      ),
      '<ol type="1"><li><p>A</p><ol type="a"><li><p>B</p></li></ol></li></ol>'
    );
    assert.equal(
      html('\\begin{description}\\item[K] V\\end{description}'),
      '<dl><dt>K</dt><dd><p>V</p></dd></dl>'
    );
    assert.equal(
      html('\\begin{itemize}\\item[+] A\\end{itemize}'),
      '<ul class="plain"><li><p>+ A</p></li></ul>'
    );
  });

  test('tables: header cells, no columns that only draw', () => {
    assert.equal(
      html(
        '\\begin{tabular}{|l|r|l@{m}|}\\hline\\multicolumn{2}{|c|}{All} & C\\\\\\hline a & 1 & 2\\\\\\hline\\end{tabular}'
      ),
      '<table><thead><tr><th scope="colgroup" class="c" colspan="2">All</th><th scope="col">Cm</th></tr></thead><tbody><tr><td>a</td><td class="r">1</td><td>2m</td></tr></tbody></table>'
    );
  });

  test('figures: the picture, its description, its caption', () => {
    assert.equal(
      html(
        '\\begin{figure}\\includegraphics[width=72bp,alt={Rising}]{plot}\\caption{Cap}\\end{figure}'
      ),
      '<figure><p><img src="data:image/png;base64,AA" alt="Rising" width="96"></p><figcaption>Figure\u00a01: Cap</figcaption></figure>'
    );
    assert.match(
      html('\\includegraphics[alt={A map}]{gone}'),
      /\[Figure: A map\]/
    );
  });

  test('equations keep their MathML, number and words', () =>
    assert.match(
      html('\\begin{equation}x^2\\end{equation}'),
      /<math[^>]* alttext="x\^2">.*<\/math><\/span><span>\(1\)<\/span>/
    ));

  test('algorithms keep their lines and nesting', () =>
    assert.equal(
      html(
        '\\begin{algorithmic}[1]\\If{x}\\State go\\EndIf\\end{algorithmic}',
        '\\usepackage{algpseudocode}'
      )
        .match(/margin-left: [\d.]+em">\d:/g)
        ?.join(' '),
      'margin-left: 0em">1: margin-left: 1.5em">2: margin-left: 0em">3:'
    ));

  test('code, styles and verbatim', () => {
    assert.match(
      html('\\begin{lstlisting}\na  b\n\\end{lstlisting}'),
      /<pre><code>a {2}b<\/code><\/pre>/
    );
    assert.equal(
      html('\\textbf{b} \\textit{i} \\emph{e} \\texttt{t} \\textsc{s}'),
      '<p><b>b</b> <i>i</i> <em>e</em> <code>t</code> <span class="sc">s</span></p>'
    );
    assert.match(
      html('\\begin{verbatim}\nx <y\n\\end{verbatim}'),
      /<pre>x &lt;y/
    );
  });
});

suite('checks', () => {
  const check = (body: string, preamble = '\\title{T}') =>
    accessChecks(render(body, preamble), {}).map((f) => f.message);

  test('a good document has nothing to fix', () =>
    assert.deepEqual(
      check(
        '\\maketitle\\section{A}\\subsection{B}\\includegraphics[alt={Rising}]{plot}\n\\begin{tabular}{ll}a&b\\\\\\hline c&d\\end{tabular}'
      ),
      []
    ));

  test('no title, a skipped level, no description, no header', () => {
    const found = check(
      '\\section{A}\\subsubsection{B}\\includegraphics{plot}\\includegraphics[alt={plot.png}]{plot}\n\\begin{tabular}{ll}a&b\\\\c&d\\end{tabular}',
      ''
    );
    assert.equal(found.length, 5);
    for (const [i, re] of [
      /no title/,
      /skips a level/,
      /no description/,
      /only by a file name/,
      /no header row/,
    ].entries())
      assert.match(found[i], re);
  });

  test('where to fix it; faint colours, once a picture', () => {
    const body =
      '\\maketitle\\includegraphics[alt={A}]{plot} \\includegraphics[alt={B}]{plot}';
    const found = accessChecks(render(body, '\\title{T}'), {
      'plot.png': [{ colour: '#ffff00', background: '#ffffff', ratio: 1 }],
    });
    assert.equal(found.length, 1);
    assert.match(found[0].message, /#ffff00 on #ffffff \(1:1\)/);
    assert.ok(found[0].range!.end > found[0].range!.start);
  });
});

suite('contrast', () => {
  const image = (...parts: [number[], number][]) =>
    Uint8Array.from(parts.flatMap(([c, n]) => Array(n).fill(c).flat()));

  test('WCAG’s ratio', () => {
    assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21);
    assert.equal(
      contrastRatio([118, 118, 118], [255, 255, 255]).toFixed(2),
      '4.54'
    );
  });

  test('a pale colour on white; not a dark one, a grey, or a speck', () => {
    const found = faintColours(
      image(
        [[255, 255, 255, 255], 900],
        [[255, 230, 0, 255], 40],
        [[0, 0, 160, 255], 40],
        [[220, 220, 220, 255], 19],
        [[0, 255, 0, 255], 1]
      )
    );
    assert.deepEqual(found, [
      { colour: '#ffe600', background: '#ffffff', ratio: 1.2 },
    ]);
  });

  test('transparent is white; a photograph can’t be judged', () => {
    assert.deepEqual(faintColours(image([[0, 0, 0, 0], 10])), []);
    const photo = Array.from({ length: 1000 }, (_, i): [number[], number] => [
      [i % 256, (i * 7) % 256, (i * 13) % 256, 255],
      1,
    ]);
    assert.equal(faintColours(image(...photo)), null);
    assert.deepEqual(faintColours(new Uint8Array()), []);
  });
});
