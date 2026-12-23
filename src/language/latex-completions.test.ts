import { describe, test } from 'node:test';
import assert from 'node:assert';
import { latexCompletionsAt } from './latex-completions.ts';

/** Complete at the `|` in `text`. */
function at(marked: string) {
  const offset = marked.indexOf('|');
  const text = marked.replace('|', '');
  const found = latexCompletionsAt(text, offset);
  return (
    found && {
      ...found,
      labels: found.items.map((i) => i.label),
      item: (label: string) => found.items.find((i) => i.label === label),
      replaced: text.slice(found.replace.start, found.replace.end),
    }
  );
}

describe('commands', () => {
  test('a backslash offers the registry’s commands with their docs', () => {
    const r = at('See \\sec|')!;
    assert.equal(r.kind, 'command');
    assert.equal(r.replaced, '\\sec');
    assert.match(r.item('\\section')!.detail, /numbered section/);
    assert.ok(at('\\|')!.labels.includes('\\cite'));
  });

  test('mandatory arguments become braces to fill in', () => {
    assert.equal(at('\\sec|')!.item('\\section')!.insert, '\\section{$1}');
    assert.equal(
      at('\\multi|')!.item('\\multicolumn')!.insert,
      '\\multicolumn{$1}{$2}{$3}'
    );
    assert.equal(at('\\make|')!.item('\\maketitle')!.insert, '\\maketitle');
  });

  test('braces already there are kept', () => {
    assert.equal(at('\\sec|{A}')!.item('\\section')!.insert, '\\section');
    assert.equal(at('\\sec|[a]{A}')!.item('\\section')!.insert, '\\section');
  });

  test('completing inside a name replaces all of it', () => {
    assert.equal(at('\\sec|tion{A}')!.replaced, '\\section');
  });

  test('keys are asked for after choosing \\cite or \\ref', () => {
    assert.equal(at('\\ci|')!.item('\\citep')!.asksKey, true);
    assert.equal(at('\\re|')!.item('\\ref')!.asksKey, true);
    assert.equal(at('\\em|')!.item('\\emph')!.asksKey, false);
  });

  test('maths commands only in maths', () => {
    assert.ok(!at('\\al|')!.labels.includes('\\alpha'));
    assert.ok(at('$\\al|$')!.labels.includes('\\alpha'));
    assert.ok(at('$\\fr|$')!.labels.includes('\\frac'));
    assert.equal(at('$\\fr|$')!.item('\\frac')!.insert, '\\frac{$1}{$2}');
    assert.ok(
      at('\\begin{align}\n\\al|\n\\end{align}')!.labels.includes('\\alpha')
    );
  });

  test('each command once, names only', () => {
    const { labels } = at('$\\|$')!;
    assert.equal(new Set(labels).size, labels.length);
    assert.ok(labels.every((l) => /^\\[A-Za-z]+$/.test(l)));
  });

  test('nothing in prose, comments, verbatim or after a line break', () => {
    for (const s of [
      'transf|',
      'The |',
      '% \\sec|',
      '\\\\sec|',
      '\\begin{verbatim}\n\\se|\n\\end{verbatim}',
      'a \\verb+\\se|+',
    ])
      assert.equal(at(s), null, s);
  });
});

describe('environments', () => {
  test('\\begin{ offers environments and closes them', () => {
    const r = at('\\begin{equ|')!;
    assert.equal(r.kind, 'environment');
    assert.equal(r.replaced, 'equ');
    assert.equal(
      r.item('equation')!.insert,
      'equation}\n\t$0\n\\end{equation}'
    );
    // The editor closed the brace: it is replaced too.
    assert.equal(at('\\begin{equ|}')!.replaced, 'equ}');
  });

  test('an environment already closed only changes its name', () => {
    const r = at('\\begin{equ|}\nx\n\\end{equation}')!;
    assert.equal(r.replaced, 'equ');
    assert.equal(r.item('equation')!.insert, 'equation');
  });

  test('\\end{ offers the names of open environments', () => {
    const r = at('\\begin{itemize}\n\\item a\n\\end{|')!;
    assert.deepEqual(r.labels, ['itemize']);
    assert.equal(r.item('itemize')!.insert, 'itemize}');
    assert.equal(
      at('\\begin{itemize}\n\\end{it|}')!.item('itemize')!.insert,
      'itemize'
    );
  });
});

test('an environment inside another, not yet closed, is closed', () => {
  const r = at('\\begin{document}\n\\begin{tab|}\n\\end{document}')!;
  assert.equal(r.item('tabular')!.insert, 'tabular}{$1}\n\t$0\n\\end{tabular}');
});

describe('labels', () => {
  const doc = (ref: string) =>
    `\\section{A}\\label{sec:alpha}\n\\begin{equation}\\label{eq:one}x\\end{equation}\n${ref}`;

  test('\\ref offers the labels, across the colon', () => {
    const r = at(doc('\\ref{sec:al|'))!;
    assert.equal(r.kind, 'label');
    assert.equal(r.replaced, 'sec:al');
    assert.deepEqual(r.labels, ['sec:alpha']);
    assert.equal(r.item('sec:alpha')!.detail, 'line 1');
    assert.deepEqual(at(doc('\\eqref{|}'))!.labels, ['sec:alpha', 'eq:one']);
  });

  test('a label matches on any part, starts first', () => {
    assert.deepEqual(at(doc('\\ref{one|}'))!.labels, ['eq:one']);
    assert.deepEqual(at(doc('\\ref{e|}'))!.labels, ['eq:one', 'sec:alpha']);
  });

  test('nothing after the closing brace, or when no label matches', () => {
    assert.equal(at(doc('\\ref{eq:one}|')), null);
    assert.deepEqual(at(doc('\\ref{zz|}'))!.labels, []);
  });
});
