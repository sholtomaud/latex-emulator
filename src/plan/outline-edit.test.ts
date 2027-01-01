import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { outlineEdits, planMarkdown } from './outline-edit.ts';
import { replaceText } from '../changes/changes.ts';
import type { Range } from '../latex/source.ts';

const SRC = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
% plan: Why.
% plan: - the gap
Two words.

\section{System}\label{sec:sys}
Three more words.
\subsection{Solvers}
It solves. % TODO: how
\subsection*{Stores}
They store.

\section{Limits}
\bibliography{refs}
\end{document}
`;
const MD = `# Introduction
Why.
- the gap

# System

## Solvers

## Stores

# Limits
`;

/** The LaTeX once the plan reads `markdown`, and what it says it does. */
function save(markdown: string, source = SRC, pending: Range[] = []) {
  const r = outlineEdits(source, markdown, pending);
  assert.ok(!('problem' in r), 'problem' in r ? r.problem : '');
  return { ...r, text: replaceText(source, r.edits) };
}
const problem = (markdown: string, source = SRC, pending: Range[] = []) => {
  const r = outlineEdits(source, markdown, pending);
  assert.ok('problem' in r);
  return r.problem;
};
const body = (text: string) =>
  text.slice(
    text.indexOf('\\begin{document}\n') + 17,
    text.indexOf('\n\\end{')
  );

describe('the plan as Markdown (ADR 0088)', () => {
  test('headings and the notes under them', () => {
    assert.equal(planMarkdown(SRC), MD);
    assert.equal(planMarkdown('\\begin{document}\nText.\n\\end{document}'), '');
  });

  test('nothing changed, nothing done: in every fixture too', () => {
    assert.deepEqual(save(MD).edits, []);
    let seen = 0;
    for (const name of readdirSync('fixtures')) {
      const file = `fixtures/${name}/input.tex`;
      if (!existsSync(file)) continue;
      const source = readFileSync(file, 'utf8');
      const r = outlineEdits(source, planMarkdown(source), []);
      assert.deepEqual('problem' in r ? r : r.edits, [], name);
      seen++;
    }
    assert.ok(seen > 5);
  });

  test('a note that looks like a heading stays a note', () => {
    const src = '\\section{A}\n% plan: # not one\n% plan: \\# nor this';
    assert.equal(planMarkdown(src), '# A\n\\# not one\n\\\\# nor this\n');
    assert.deepEqual(save(planMarkdown(src), src).edits, []);
  });
});

describe('saving the plan changes the LaTeX', () => {
  test('from nothing', () => {
    const { text, steps } = save(
      '# Introduction\n- why\n\n## Aims\n\n# R&D',
      '\\begin{document}\nText.\n\n\\bibliography{r}\n\\end{document}'
    );
    assert.equal(
      body(text),
      'Text.\n\n\\section{Introduction}\n% plan: - why\n\n\\subsection{Aims}\n\n\\section{R\\&D}\n\n\\bibliography{r}'
    );
    assert.deepEqual(steps, ['Add “Introduction”', 'Add “Aims”', 'Add “R&D”']);
    assert.equal(save('# A', '').text, '\n\n\\section{A}');
  });

  test('add, in its place', () => {
    const { text, steps } = save(MD.replace('# System', '# Data\n\n# System'));
    assert.match(
      text,
      /Two words\.\n\n\\section\{Data\}\n\n\\section\{System\}/
    );
    assert.deepEqual(steps, ['Add “Data”']);
    assert.match(
      save(`# First\n${MD}`).text,
      /\{document\}\n\\section\{First\}\n\n\\section\{Int/
    );
    assert.match(
      save(`${MD}\n# Last\nx`).text,
      /\\section\{Limits\}\n\n\\section\{Last\}\n% plan: x\n\\bibliography/
    );
  });

  test('reword: only the title changes', () => {
    const { text, steps, edits } = save(MD.replace('# System', '# The model'));
    assert.match(text, /\\section\{The model\}\\label\{sec:sys\}\nThree/);
    assert.deepEqual(steps, ['Rename “System” to “The model”']);
    assert.equal(edits.length, 1);
  });

  test('a subsection taken out isn’t taken for the section after it', () => {
    assert.deepEqual(
      save('# Introduction\nWhy.\n- the gap\n# System\n# Edges').steps,
      [
        'Rename “Limits” to “Edges”',
        'Remove “Solvers” and the 2 words in it',
        'Remove “Stores” and the 2 words in it',
      ]
    );
  });

  test('reorder: a section goes with its text, and comments can follow it', () => {
    const { text, steps, moved } = save(
      '# System\n\n## Stores\n\n## Solvers\n\n# Introduction\nWhy.\n- the gap\n\n# Limits'
    );
    assert.equal(
      body(text),
      String.raw`\section{System}\label{sec:sys}
Three more words.

\subsection*{Stores}
They store.
\subsection{Solvers}
It solves. % TODO: how

\section{Introduction}
% plan: Why.
% plan: - the gap
Two words.
\section{Limits}
\bibliography{refs}`
    );
    assert.equal(steps.length, 2);
    for (const quote of ['Two words', 'They store', 'It solves']) {
      const at = SRC.indexOf(quote);
      const m = moved.find((x) => x.from.start <= at && at < x.from.end);
      if (m) assert.equal(text.indexOf(quote), at - m.from.start + m.to);
    }
    assert.ok(moved.length >= 2);
  });

  test('moved and changed at once', () => {
    const { text, steps } = save(
      '# System\n\n## Solvers\n\n## Stores\n\n# Limits\n\n## Introduction\nHow.'
    );
    assert.match(
      text,
      /\\section\{Limits\}\n\n\\subsection\{Introduction\}\n% plan: How\.\nTwo words\.\n\\bibliography/
    );
    assert.deepEqual(steps, [
      'Move “Introduction” after “Limits”',
      'Make “Introduction” a subsection',
      'Change the note on “Introduction”',
    ]);
  });

  test('remove: says how many words go with it', () => {
    const { text, steps } = save(MD.replace('## Solvers\n\n', ''));
    assert.match(text, /more words\.\n\\subsection\*\{Stores\}/);
    assert.deepEqual(steps, ['Remove “Solvers” and the 2 words in it']);
    const all = save('');
    assert.equal(body(all.text), '\\bibliography{refs}');
    assert.equal(all.steps.at(-1), 'Remove “Limits”');
  });

  test('notes: added, changed, and taken away', () => {
    const { text, steps } = save(
      MD.replace('Why.\n- the gap\n', '').replace('# Limits', '# Limits\n- two')
    );
    assert.match(text, /\\section\{Introduction\}\nTwo words/);
    assert.match(text, /\\section\{Limits\}\n% plan: - two\n\\bib/);
    assert.deepEqual(steps, [
      'Change the note on “Introduction”',
      'Change the note on “Limits”',
    ]);
  });

  test('two with one title stay with the sections they are in', () => {
    const src =
      '\\section{A}\n\\subsection{Results}\na\n\\section{B}\n\\subsection{Results}\nb';
    assert.match(
      save('# B\n## Results\n# A\n## Results', src).text,
      /\\section\{B\}\s+\\subsection\{Results\}\nb\s+\\section\{A\}\s+\\subsection\{Results\}\na/
    );
  });

  test('chapters are the top headings where there are any', () => {
    const src =
      '\\begin{document}\n\\chapter{One}\n\\section{S}\n\\end{document}';
    assert.equal(planMarkdown(src), '# One\n\n## S\n');
    assert.match(
      save('# One\n\n## S\n\n# Two\n\n## T', src).text,
      /\\section\{S\}\n\n\\chapter\{Two\}\n\n\\section\{T\}/
    );
  });
});

describe('what can’t be saved says why, and changes nothing', () => {
  test('plans that aren’t sections yet', () => {
    assert.match(problem('Words first.\n# A'), /Start with a heading/);
    assert.match(problem('# A\n#'), /has no title/);
    assert.match(problem('# Open {'), /“Open \{”.*braces/);
    assert.match(problem('# A\n#### B'), /“B” is too deep/);
  });

  test('nothing crosses into or out of the appendix', () => {
    const src =
      '\\section{A}\na\n\\section{B}\nb\n\\appendix\n\\section{C}\nc\n\\section{D}\nd';
    assert.match(problem('# A\n# C\n# B\n# D', src), /\\appendix/);
    assert.match(
      save('# B\n# A\n# X\n# D\n# C', src).text,
      /\{B\}[^]*\{A\}[^]*\{X\}[^]*\\appendix[^]*\{D\}[^]*\{C\}/
    );
  });

  test('front matter and a style named first keep their place', () => {
    const src =
      '\\bibliographystyle{plain}\n\\begin{document}\n\\section{A}\na\n\\end{document}';
    assert.match(
      save('# New\n# A', src).text,
      /\{document\}\n\\section\{New\}\n\n\\section\{A\}/
    );
  });

  test('a section with tracked changes can’t be moved, so others move round it', () => {
    const at = (s: string) => ({
      start: SRC.indexOf(s),
      end: SRC.indexOf(s) + 2,
    });
    const swapped =
      '# Introduction\nWhy.\n- the gap\n# System\n## Stores\n## Solvers\n# Limits';
    for (const s of ['It solves', 'They store'])
      assert.equal(save(swapped, SRC, [at(s)]).steps.length, 1);
    assert.match(
      problem(swapped, SRC, [at('It solves'), at('They store')]),
      /tracked changes: accept or reject them/
    );
  });

  test('a heading without braces can’t be reworded here', () => {
    assert.match(problem('# B', '\\section A\ntext'), /in the text/);
  });
});
