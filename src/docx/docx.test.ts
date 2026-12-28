import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzip } from '../util/zip.ts';
import { buildDocx } from './docx.ts';
import type { DocxInput } from './docx.ts';

async function parts(body: string, input: Partial<DocxInput> = {}) {
  const source = body.includes('\\documentclass')
    ? body
    : `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`;
  const docx = await buildDocx({
    name: 'My Paper',
    source,
    bibFiles: {},
    images: [],
    bstStyles: {},
    lstLanguages: {},
    now: new Date(Date.UTC(2026, 11, 26)),
    ...input,
  });
  const files = new Map(
    (await unzip(docx.bytes)).map((f) => [f.path, f.bytes])
  );
  const text = (path: string) =>
    new TextDecoder().decode(files.get(path) ?? new Uint8Array());
  return { docx, files, text, doc: text('word/document.xml') };
}

/** The paragraphs' XML, in order (tables' included). */
const paragraphs = (xml: string) => xml.match(/<w:p>.*?<\/w:p>/gs) ?? [];
const plain = (xml: string) =>
  xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<w:instrText.*?<\/w:instrText>/g, '')
    .replace(/<w:tabs>.*?<\/w:tabs>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
const lines = (xml: string) => paragraphs(xml).map(plain);
const style = (p: string) => /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1];
/** One paragraph, or a failure that says which is missing. */
const at = (list: string[], i: number) =>
  list[i] ?? assert.fail(`no paragraph ${i}`);
/** The run holding exactly this text. */
const runOf = (xml: string, text: string) =>
  xml.match(/<w:r>.*?<\/w:r>/gs)?.find((r) => plain(r) === text) ??
  assert.fail(`no run “${text}”`);

test('the package has the parts Word needs, named after the document', async () => {
  const { docx, files, text } = await parts('Hi.');
  assert.equal(docx.fileName, 'my-paper.docx');
  assert.equal([...files.keys()][0], '[Content_Types].xml');
  for (const path of [
    '_rels/.rels',
    'word/document.xml',
    'word/_rels/document.xml.rels',
    'word/styles.xml',
    'word/numbering.xml',
    'word/settings.xml',
    'word/footnotes.xml',
    'docProps/core.xml',
  ])
    assert.ok(files.has(path), path);
  assert.match(text('docProps/core.xml'), /2026-12-26T00:00:00Z/);
});

test('changes a co-author makes are tracked from the start', async () => {
  const { text } = await parts('Hi.');
  assert.match(text('word/settings.xml'), /<w:trackRevisions\/>/);
});

test('paragraphs: indented as LaTeX does, text escaped', async () => {
  const { doc } = await parts('\\section{One}\nFirst \\& <b>.\n\nSecond.');
  const ps = paragraphs(doc);
  assert.deepEqual(ps.map(style), ['Heading1', 'BodyTextFirst', 'BodyText']);
  assert.equal(plain(at(ps, 0)), '1\tOne');
  assert.equal(plain(at(ps, 1)), 'First & <b>.');
  assert.match(doc, /First &amp; &lt;b&gt;\./);
});

test('font commands become run formatting; \\emph toggles', async () => {
  const { doc } = await parts(
    'a \\textbf{bold} \\emph{it \\emph{up}} \\texttt{tt} \\textsc{sc} \\underline{un} {\\small sm}'
  );
  assert.match(runOf(doc, 'bold'), /<w:b\/>/);
  assert.match(runOf(doc, 'it '), /<w:i\/>/);
  assert.match(runOf(doc, 'up'), /<w:i w:val="0"\/>/);
  assert.match(runOf(doc, 'tt'), /Courier New.*<w:noProof\/>/);
  assert.match(runOf(doc, 'sc'), /<w:smallCaps\/>/);
  assert.match(runOf(doc, 'un'), /<w:u w:val="single"\/>/);
  assert.match(runOf(doc, 'sm'), /<w:sz w:val="18"\/>/);
});

test('line breaks, page breaks, logos and soft hyphens', async () => {
  const { doc } = await parts('a\\\\b \\LaTeX{} hy\\-phen\n\\newpage\nNext');
  const ps = paragraphs(doc);
  assert.equal(plain(at(ps, 0)), 'a\nb LaTeX hyphen');
  assert.match(at(ps, 0), /<w:softHyphen\/>/);
  assert.match(at(ps, 1), /<w:pageBreakBefore\/>/);
});

test('the title block', async () => {
  const { doc, text } = await parts(
    '\\documentclass{article}\\title{My Title}\\author{Ann \\and Bo}\\date{May}\\begin{document}\\maketitle\\begin{abstract}Short.\\end{abstract}\\end{document}'
  );
  const ps = paragraphs(doc);
  assert.deepEqual(
    ps.map((p) => [style(p), plain(p)]),
    [
      ['Title', 'My Title'],
      ['Author', 'Ann'],
      ['Author', 'Bo'],
      ['Date', 'May'],
      ['AbstractHeading', 'Abstract'],
      ['Abstract', 'Short.'],
    ]
  );
  assert.match(text('docProps/core.xml'), /<dc:title>My Title</);
});

test('lists are Word lists; each enumerate starts again', async () => {
  const { doc, text } = await parts(
    '\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\end{enumerate}x\\begin{enumerate}\\item C\\end{enumerate}\\begin{itemize}\\item D\n\nE\\end{itemize}'
  );
  const ps = paragraphs(doc);
  assert.deepEqual(ps.map(plain), ['A', 'B', 'x', 'C', 'D', 'E']);
  const num = (p: string) =>
    /<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"/.exec(p)?.slice(1);
  const [a, b, , c, d, e] = ps.map(num);
  assert.equal(a![0], '0');
  assert.equal(b![0], '1');
  assert.notEqual(a![1], c![1]);
  assert.equal(e, undefined);
  const numbering = text('word/numbering.xml');
  for (const n of [a, b, c, d])
    assert.match(numbering, new RegExp(`<w:num w:numId="${n![1]}"`));
  assert.match(numbering, /<w:startOverride w:val="1"\/>/);
});

test('labels of one’s own are typed out', async () => {
  const { doc } = await parts(
    '\\begin{itemize}\\item[+] A\\end{itemize}\\begin{description}\\item[Term] is\\end{description}\\begin{enumerate}\\item[0.] own\\item auto\\end{enumerate}'
  );
  assert.deepEqual(lines(doc), ['+\tA', 'Term\u2003is', '0.\town', 'auto']);
  assert.match(runOf(doc, 'Term'), /<w:b\/>/);
});

test('footnotes are Word footnotes', async () => {
  const { doc, text } = await parts('A\\footnote{Note one.} b\\footnote{Two.}');
  assert.equal(doc.match(/<w:footnoteReference /g)?.length, 2);
  const notes = text('word/footnotes.xml');
  assert.match(
    notes,
    /<w:footnote w:id="1">.*Note one\..*<w:footnote w:id="2">.*Two\./s
  );
  // Not repeated in the text.
  assert.doesNotMatch(doc, /Note one/);
});

test('a footnote with a number of its own keeps it', async () => {
  const { doc } = await parts(
    'A\\footnote{x} b\\footnote[7]{Seven} c\\footnote{y}'
  );
  assert.match(
    doc,
    /<w:footnoteReference w:customMarkFollows="1" w:id="2"\/><w:t[^>]*>7</
  );
  assert.equal(doc.match(/customMarkFollows/g)?.length, 1);
});

test('maths in a line and displayed', async () => {
  const { doc } = await parts('Let $x$ be \\[ x^2 \\] so.');
  assert.match(doc, /Let .*<m:oMath><m:r>.*be/s);
  assert.match(doc, /<m:oMathPara>.*<m:sSup>/s);
  assert.doesNotMatch(doc, /<w:tbl>/);
});

test('a numbered equation has its number at the right, and references to it', async () => {
  const { doc } = await parts(
    '\\begin{equation}\\label{e} x \\end{equation} See \\eqref{e}.'
  );
  const table = /<w:tbl>.*?<\/w:tbl>/s.exec(doc)![0];
  assert.match(table, /<m:oMathPara>/);
  assert.match(table, /<w:jc w:val="right"\/>.*\(1\)/s);
  assert.match(plain(doc), /See \(1\)\./);
});

test('align: aligned cells, and a number per row unless starred', async () => {
  const { doc } = await parts('\\begin{align}a&=b\\\\c&=d\\end{align}');
  assert.equal(doc.match(/<w:tr>/g)?.length, 2);
  assert.match(plain(doc), /\(1\).*\(2\)/s);
  const star = await parts('\\begin{align*}a&=b\\\\c&=d\\end{align*}');
  assert.equal(star.doc.match(/<w:tr>/g)?.length, 2);
  assert.match(star.doc, /<m:jc m:val="right"\/>.*<m:jc m:val="left"\/>/s);
  assert.doesNotMatch(plain(star.doc), /\(1\)/);
});

test('gather and multline without numbers: a line each', async () => {
  const { doc } = await parts('\\begin{multline*}a\\\\b\\\\c\\end{multline*}');
  assert.equal(doc.match(/<m:oMathPara>/g)?.length, 3);
  assert.match(doc, /<m:jc m:val="left"\/>.*<m:jc m:val="right"\/>/s);
});

test('tables: rules, spans, alignment and captions', async () => {
  const { doc } = await parts(
    '\\begin{table}\\centering\\caption{Cap}\\begin{tabular}{|l|r|}\\hline \\multicolumn{2}{|c|}{Wide}\\\\ \\cline{2-2} a & b\\\\ \\hline\\end{tabular}\\end{table}'
  );
  assert.deepEqual(lines(doc).filter(Boolean), [
    'Table\u00a01: Cap',
    'Wide',
    'a',
    'b',
  ]);
  assert.equal(doc.match(/<w:gridCol /g)?.length, 2);
  assert.match(doc, /<w:gridSpan w:val="2"\/>/);
  const cells = doc.match(/<w:tc>.*?<\/w:tc>/gs)!;
  assert.equal(cells.length, 3);
  assert.match(at(cells, 0), /<w:top w:val="single".*<w:left .*<w:right /s);
  // \cline{2-2} is above b only.
  assert.doesNotMatch(at(cells, 1), /<w:top /);
  assert.match(at(cells, 2), /<w:top .*<w:bottom /s);
  assert.match(at(cells, 2), /<w:jc w:val="right"\/>/);
  assert.match(doc, /<w:tblPr>.*<w:jc w:val="center"\/>/s);
});

test('@{…} text is a column of its own, and || a double rule', async () => {
  const { doc } = await parts(
    '\\begin{tabular}{l@{--}l||p{2cm}}a&b&c\\end{tabular}'
  );
  assert.deepEqual(lines(doc).filter(Boolean), ['a', '–', 'b', 'c']);
  assert.match(doc, /w:val="double"/);
  // 2cm = 1134 twips, plus the cell's margins.
  assert.match(doc, /<w:gridCol w:w="13\d\d"\/><\/w:tblGrid>/);
});

test('two tables in a row stay two tables', async () => {
  const t = '\\begin{tabular}{l}a\\end{tabular}\n\n';
  const { doc } = await parts(t + t);
  assert.doesNotMatch(doc, /<\/w:tbl><w:tbl>/);
  // Word needs a paragraph after the last one, too.
  assert.doesNotMatch(doc, /<\/w:tbl><w:sectPr/);
});

test('figures: the image at its size, with its rotation and caption', async () => {
  const bytes = new Uint8Array(
    readFileSync('fixtures/figure-basic/images/plot.png')
  );
  const { doc, files, text } = await parts(
    '\\begin{figure}\\centering\\includegraphics[width=72bp,angle=90]{plot}\\includegraphics{plot}\\caption{A plot}\\end{figure}',
    { images: [{ name: 'plot.png', bytes }] }
  );
  assert.deepEqual(files.get('word/media/image1.png'), bytes);
  // The same file twice is stored once.
  assert.ok(!files.has('word/media/image2.png'));
  assert.match(text('word/_rels/document.xml.rels'), /media\/image1\.png/);
  assert.match(text('[Content_Types].xml'), /Extension="png"/);
  assert.match(doc, /<a:xfrm rot="16200000">/);
  assert.match(doc, /descr="plot\.png"/);
  const ids = [...doc.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, 2);
});

test('an image Word can’t show leaves its name, and is reported', async () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 /MediaBox [0 0 72 72]');
  const { doc, docx } = await parts(
    '\\includegraphics{fig}\n\n\\includegraphics{gone}',
    { images: [{ name: 'fig.pdf', bytes: pdf }] }
  );
  assert.match(plain(doc), /\[fig\.pdf\].*\[gone\]/s);
  assert.deepEqual(docx.leftOut, ['fig.pdf', 'gone']);
  assert.doesNotMatch(doc, /<w:drawing>/);
});

test('verbatim and listings keep their spaces and lines', async () => {
  const { doc } = await parts(
    '\\begin{verbatim}\na  b\n  c\n\\end{verbatim}\n\\begin{lstlisting}[numbers=left,basicstyle=\\ttfamily]\nif x:\n    y  z\n\\end{lstlisting}\n\\verb|q  r|'
  );
  const ps = paragraphs(doc);
  assert.equal(plain(at(ps, 0)), 'a  b\n  c');
  assert.equal(style(at(ps, 0)), 'Code');
  assert.equal(plain(at(ps, 1)), '1\tif x:');
  assert.equal(plain(at(ps, 2)), '2\t    y  z');
  assert.equal(plain(at(ps, 3)), 'q  r');
});

test('listings in flexible columns keep their indentation', async () => {
  const { doc } = await parts(
    '\\begin{lstlisting}[columns=flexible,basicstyle=\\ttfamily]\nif x:\n    y = z\n\\end{lstlisting}'
  );
  assert.deepEqual(lines(doc), ['if x:', '    y = z']);
});

test('algorithms: numbers, nesting and comments', async () => {
  const { doc } = await parts(
    '\\usepackage{algpseudocode}\\begin{algorithm}\\caption{Euclid}\\begin{algorithmic}[1]\\Require $n$\\While{$b$}\\State go\\Comment{why}\\EndWhile\\end{algorithmic}\\end{algorithm}'
  );
  const got = lines(doc);
  assert.match(at(got, 0), /^Algorithm\u00a01 Euclid$/);
  assert.match(at(got, 1), /^Require: n$/);
  assert.match(at(got, 2), /^1:\twhile b do$/);
  assert.match(at(got, 3), /^2:\tgo\t▷ why$/);
  const left = (p: string) => Number(/w:left="(\d+)"/.exec(p)![1]);
  const ps = paragraphs(doc);
  assert.ok(left(at(ps, 3)) > left(at(ps, 2)));
});

test('the bibliography is a list of references', async () => {
  const { doc } = await parts(
    'See \\cite{a}.\\begin{thebibliography}{9}\\bibitem{a} Ann. Title.\\end{thebibliography}'
  );
  const ps = paragraphs(doc);
  assert.deepEqual(ps.map(plain), [
    'See [1].',
    'References',
    '[1]\tAnn. Title.',
  ]);
  assert.equal(style(at(ps, 2)), 'Bibliography');
});

test('the table of contents is a Word field, with no page numbers yet', async () => {
  const { doc } = await parts(
    '\\tableofcontents\\section{One}\\subsection{Two}'
  );
  assert.match(doc, /<w:instrText[^>]*> TOC \\o &quot;1-3&quot;/);
  assert.deepEqual(lines(doc).slice(0, 3), ['Contents', '1\tOne', '1.1\tTwo']);
  assert.doesNotMatch(doc, /\?\?/);
  assert.equal(doc.match(/w:fldCharType="begin"/g)?.length, 1);
  assert.equal(doc.match(/w:fldCharType="end"/g)?.length, 1);
});

test('quotes, alignment and unknown environments keep their text', async () => {
  const { doc } = await parts(
    '\\begin{quote}Q\\end{quote}\\begin{center}C\\end{center}{\\raggedleft R\\par}\\begin{foo}F\\end{foo}\\begin{quote}\\small S\\end{quote}'
  );
  const ps = paragraphs(doc);
  assert.deepEqual(ps.map(plain), ['Q', 'C', 'R', 'F', 'S']);
  assert.match(at(ps, 0), /<w:ind w:left="\d+" w:right="\d+"/);
  assert.match(at(ps, 1), /<w:jc w:val="center"\/>/);
  assert.match(at(ps, 2), /<w:jc w:val="right"\/>/);
  assert.match(at(ps, 4), /<w:sz w:val="18"\/>/);
});

test('page size, margins and the page number come from the class', async () => {
  const { doc, text } = await parts(
    '\\documentclass[a4paper]{article}\\begin{document}x\\end{document}'
  );
  assert.match(doc, /<w:pgSz w:w="11906" w:h="16838"\/>/);
  assert.match(text('word/footer1.xml'), / PAGE /);
  assert.doesNotMatch(doc, /<w:titlePg\/>/);
});

test('\\pagestyle{empty}: no page number in Word either', async () => {
  const { text } = await parts(
    '\\documentclass{article}\\pagestyle{empty}\\begin{document}x\\end{document}'
  );
  assert.doesNotMatch(text('word/footer1.xml'), /PAGE/);
});

test('elsarticle: front matter, its notes and first-page footer', async () => {
  const { doc, text } = await parts(
    '\\documentclass{elsarticle}\\journal{J}\\date{May}\\begin{document}\\begin{frontmatter}\\title{T}\\author[a]{Ann\\corref{c}}\\ead{a@b.c}\\cortext[c]{Corresponding}\\affiliation[a]{organization={Uni}}\\begin{abstract}Abs.\\end{abstract}\\begin{keyword}k \\sep l\\end{keyword}\\end{frontmatter}\\section{S}Text\\footnote{Real note}\\end{document}'
  );
  const all = lines(doc).join('\n');
  assert.match(all, /^T\nAnn/);
  assert.match(all, /Abstract\nAbs\.\n/);
  assert.match(all, /Keywords:\u00a0 k, l/);
  // The title page's notes have no reference: they stay with the title.
  assert.match(all, /Corresponding\n.*a@b\.c.*\n1\.\tS/s);
  assert.match(text('word/footnotes.xml'), /Real note/);
  assert.match(doc, /<w:titlePg\/>/);
  assert.match(plain(text('word/footer2.xml')), /Preprint submitted to J\tMay/);
});

test('inline markup inside headings, captions and cells survives', async () => {
  const { doc } = await parts(
    '\\section*{A $x$ \\emph{b}}\\begin{tabular}{l}\\textbf{c} $y$\\end{tabular}'
  );
  assert.match(at(paragraphs(doc), 0), /<m:oMath>.*<w:i\/>/s);
  assert.match(doc, /<w:tc>.*<w:b\/>.*<m:oMath>/s);
});
