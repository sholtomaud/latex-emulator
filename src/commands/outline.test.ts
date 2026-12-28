import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOutline, findNode, nodeDetail, revOf } from './outline.ts';
import type { OutlineNode } from './outline.ts';

const SRC = String.raw`\documentclass{article}
\title{On \emph{Energy}}
\begin{document}
\maketitle
Before any heading.

\section{Methods}\label{sec:methods}
We follow \citet{odum_1996}, as in \ref{eq:flow}:
\begin{equation}\label{eq:flow}
E = mc^2
\end{equation}
where $E$ is energy.

A second paragraph. % a remark

\subsection{Data}
\begin{table}\centering
\begin{tabular}{l}a\end{tabular}
\caption{The \textbf{data}.}\label{tab:data}
\end{table}

\section*{Thanks}
Thanks.

\section{Results}
\begin{itemize}\item One\end{itemize}
\[ a = b \]
\begin{verbatim}
x
\end{verbatim}
\bibliography{refs}
\end{document}
`;

const shape = (n: OutlineNode): unknown => [
  n.id.replace(/^(paragraph|list|equation|code):[0-9a-z]+$/, '$1'),
  ...(n.number ? [n.number] : []),
  ...(n.children ? [n.children.map(shape)] : []),
];

describe('buildOutline (#92)', () => {
  test('sections nest and are numbered; blocks are in them, in order', () => {
    const o = buildOutline(SRC);
    assert.equal(o.title, 'On Energy');
    assert.equal(o.class, 'article');
    assert.deepEqual(o.nodes.map(shape), [
      ['paragraph'],
      [
        'label:sec:methods',
        '1',
        [
          ['paragraph'],
          ['label:eq:flow'],
          ['paragraph'],
          ['paragraph'],
          ['section:data', '1.1', [['label:tab:data']]],
        ],
      ],
      ['section:thanks', [['paragraph']]],
      ['section:results', '2', [['list'], ['equation'], ['code']]],
    ]);
  });

  test('each node says what and where it is, exactly', () => {
    const o = buildOutline(SRC);
    const text = (id: string) => {
      const n = findNode(o, id)!;
      return SRC.slice(n.start, n.end);
    };
    assert.match(
      text('label:eq:flow'),
      /^\\begin\{equation\}[^]*\\end\{equation\}$/
    );
    assert.match(text('label:sec:methods'), /^\\section\{Methods\}/);
    // To the end of its last subsection, without the space after it.
    assert.match(text('label:sec:methods'), /\\end\{table\}$/);
    const first = o.nodes[0];
    assert.equal(SRC.slice(first.start, first.end), 'Before any heading.');
    assert.deepEqual(first.lines, [5, 5]);
    const table = findNode(o, 'label:tab:data')!;
    assert.equal(table.kind, 'table');
    assert.equal(table.title, 'The data.');
    const second = findNode(o, 'label:sec:methods')!.children![3];
    // A trailing comment isn't part of what an edit replaces.
    assert.equal(SRC.slice(second.start, second.end), 'A second paragraph.');
  });

  test('ids stay put when other text changes; a changed paragraph has a new one', () => {
    const before = buildOutline(SRC);
    const after = buildOutline(SRC.replace('Before any', 'New.\n\nBefore any'));
    const ids = (ns: OutlineNode[]): string[] =>
      ns.flatMap((n) => [n.id, ...ids(n.children ?? [])]);
    const now = new Set(ids(after.nodes));
    for (const id of ids(before.nodes)) assert.ok(now.has(id), id);
    const changed = buildOutline(SRC.replace('A second', 'Another'));
    const gone = findNode(before, 'label:sec:methods')!.children![3];
    assert.equal(findNode(changed, gone.id), null);
    // A labelled node keeps its id; its rev shows that it changed.
    const m = [before, changed].map((o) => findNode(o, 'label:sec:methods')!);
    assert.notEqual(m[0].rev, m[1].rev);
  });

  test('the same text or title twice: told apart', () => {
    const o = buildOutline(
      '\\section{A}\n\nSame.\n\nSame.\n\n\\section{A}\n\n\\section{É}\n'
    );
    const [a, b, c] = o.nodes;
    assert.deepEqual(
      [a.id, b.id, c.id],
      ['section:a', 'section:a~2', 'section:e']
    );
    const [p, q] = a.children!;
    assert.equal(q.id, `${p.id}~2`);
    assert.equal(findNode(o, q.id), q);
  });

  test('elsarticle’s frontmatter and an abstract; broken and empty input', () => {
    const o = buildOutline(
      '\\documentclass{elsarticle}\\begin{document}\\begin{frontmatter}\\title{T}\\begin{abstract}Short.\\end{abstract}\\end{frontmatter}\\section{I}\\end{document}'
    );
    assert.deepEqual(
      o.nodes.map((n) => n.kind),
      ['abstract', 'section']
    );
    assert.deepEqual(buildOutline('').nodes, []);
    assert.equal(buildOutline('\\begin{equation} x').nodes.length, 1);
    assert.equal(buildOutline('\\begin{document} One {').nodes.length, 1);
  });

  test('a theorem or another environment is a block with its own name', () => {
    const o = buildOutline(
      '\\begin{quote}Q\\end{quote}\n\\begin{algorithm}\\caption{Go}\\end{algorithm}'
    );
    assert.deepEqual(
      o.nodes.map((n) => [n.kind, n.title ?? n.environment]),
      [
        ['environment', 'quote'],
        ['algorithm', 'Go'],
      ]
    );
  });
});

describe('nodeDetail', () => {
  test('the text, what it cites and refers to, and its parts by excerpt', () => {
    const d = nodeDetail(SRC, buildOutline(SRC), 'label:sec:methods')!;
    assert.deepEqual(d.cites, ['odum_1996']);
    assert.deepEqual(d.refers_to, ['eq:flow']);
    assert.deepEqual(d.labels, ['sec:methods', 'eq:flow', 'tab:data']);
    assert.match(d.text, /^\\section/);
    assert.equal(d.rev, revOf(d.text));
    assert.match(d.parts![0].excerpt, /^We follow/);
    assert.equal(nodeDetail(SRC, buildOutline(SRC), 'label:nope'), null);
    const p = nodeDetail(SRC, buildOutline(SRC), d.parts![3].id)!;
    assert.equal(p.section, 'label:sec:methods');
    assert.equal(p.parts, undefined);
  });
});
