import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  headingLatex,
  looseTodos,
  planRows,
  sectionPlace,
  titleProblem,
} from './plan.ts';
import type { PlanRow, Suggested } from './plan.ts';
import { newThread } from '../comments/threads.ts';
import type { PlannedSection, Thread } from '../comments/threads.ts';

const SRC = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Two words.
\section{System}
\label{sec:system}
Three more words.
\subsection{Solvers}
It solves.
\section{Discussion}
\bibliography{refs}
\end{document}
`;

let n = 0;
const on = (
  quote: string,
  text: string,
  section?: PlannedSection,
  source = SRC
): Thread => {
  const start = source.indexOf(quote);
  return newThread({
    id: `t${++n}`,
    anchor: { start, end: start + quote.length, quote },
    author: 'assistant',
    text,
    at: n,
    section,
  });
};
const suggest = (quote: string, title: string, level: number, after?: string) =>
  on(quote, title, { title, about: `About ${title}`, level, after });

const show = (rows: PlanRow[]) =>
  rows.map(
    (r) => `${'  '.repeat(r.level - 1)}${r.thread ? '+ ' : ''}${r.title}`
  );

describe('the plan, worked out from the document (ADR 0084)', () => {
  test('its sections, numbered, with their words, and which are empty', () => {
    const rows = planRows(SRC, []);
    assert.deepEqual(
      rows.map((r) => [r.number, r.title, r.level, r.words, r.empty]),
      [
        ['1', 'Introduction', 1, 2, false],
        ['2', 'System', 1, 6, false],
        ['2.1', 'Solvers', 2, 2, false],
        ['3', 'Discussion', 1, 0, true],
      ]
    );
    assert.equal(
      SRC.slice(rows[1].heading!.start, rows[1].heading!.end),
      '\\section{System}'
    );
  });

  test('comments: those on a heading, and how many others are in its text', () => {
    const heading = on('\\section{System}', 'Expand it.');
    const inside = on('Three more', 'Vague.');
    const sub = on('It solves', 'What?');
    const closed = { ...on('It solves', 'x'), status: 'resolved' as const };
    const gone = { ...on('It solves', 'x'), id: 'gone' };
    gone.anchor = { start: 0, end: 0, quote: 'x' };
    const rows = planRows(SRC, [heading, inside, sub, closed, gone]);
    assert.deepEqual(rows[1].comments, [heading]);
    assert.deepEqual(rows[1].others, [inside]);
    assert.deepEqual(rows[2].others, [sub]);
    assert.deepEqual(rows[0].others, []);
  });

  test('suggested sections show where they would go', () => {
    const maths = suggest('\\section{System}', 'Maths', 2);
    const cases = suggest('\\section{System}', 'Cases', 1);
    const more = suggest('\\subsection{Solvers}', 'More solvers', 2);
    const next = suggest('\\subsection{Solvers}', 'Next', 1);
    assert.deepEqual(show(planRows(SRC, [cases, maths, more, next])), [
      'Introduction',
      'System',
      '  + Maths',
      '  Solvers',
      '  + More solvers',
      '+ Cases',
      '+ Next',
      'Discussion',
    ]);
  });

  test('one that follows or is in another suggestion shows there', () => {
    const cases = suggest('\\section{System}', 'Cases', 1);
    const setup = suggest('\\section{System}', 'Setup', 2, cases.id);
    const results = suggest('\\section{System}', 'Results', 2, setup.id);
    const limits = suggest('\\section{System}', 'Limits', 1, cases.id);
    assert.deepEqual(
      show(planRows(SRC, [cases, setup, results, limits])).slice(3),
      ['+ Cases', '  + Setup', '  + Results', '+ Limits', 'Discussion']
    );
  });

  test('before the first section, and in a document without any', () => {
    const first = suggest('\\begin{document}', 'Preface', 1);
    assert.equal(show(planRows(SRC, [first]))[0], '+ Preface');
    const bare = '\\begin{document}\nWords.\n\\end{document}';
    const only = on(
      '\\begin{document}',
      'x',
      { title: 'Introduction', about: '', level: 1 },
      bare
    );
    assert.deepEqual(show(planRows(bare, [only])), ['+ Introduction']);
  });

  test('settled ones are not suggestions; one whose place is gone is last', () => {
    const added = suggest('\\section{Discussion}', 'Discussion', 1);
    added.section!.added = true;
    const lost = suggest('\\section{System}', 'Lost', 2);
    lost.anchor = { start: 0, end: 0, quote: 'x' };
    const rows = planRows(SRC, [added, lost]);
    assert.deepEqual(show(rows).slice(3), ['Discussion', '  + Lost']);
    // Approved, not written: its comment is on its own heading.
    assert.deepEqual(rows[3].comments, [added]);
    assert.equal(rows[3].empty, true);
  });
});

describe('TODO comments in the plan (#253)', () => {
  const src = String.raw`% TODO: a title
\documentclass{article}
\begin{document}
Opening. % TODO: shorten
\section{Introduction} % TODO: reword
Two words.
% TODO: the gap
\subsection{Aims}
% TODO: write this
\section{Limits}
\end{document}`;
  const all = (t?: { text: string }[]) => t?.map((x) => x.text);

  test('each is under the section it is in', () => {
    assert.deepEqual(
      planRows(src, []).map((r) => all(r.todos)),
      [['reword', 'the gap'], ['write this'], []]
    );
    assert.deepEqual(all(looseTodos(src)), ['a title', 'shorten']);
    assert.deepEqual(all(looseTodos('Only text. % TODO: more')), ['more']);
  });

  test('a section with nothing but comments is not written', () => {
    assert.deepEqual(
      planRows(src, []).map((r) => r.empty),
      [false, true, true]
    );
  });

  test('a section suggested after one goes after its TODOs', () => {
    const t = on(
      '\\subsection{Aims}',
      'x',
      { title: 'Scope', about: '', level: 2 },
      src
    );
    const { at, text } = sectionPlace(src, [t], t as Suggested);
    assert.match(
      src.slice(0, at) + text + src.slice(at),
      /% TODO: write this\n\n\\subsection\{Scope\}\n\\section\{Limits\}/
    );
  });
});

describe('where an approved section goes', () => {
  const put = (t: Thread, all: Thread[] = [t], source = SRC) => {
    const at = sectionPlace(source, all, t as Suggested);
    return source.slice(0, at.at) + at.text + source.slice(at.at);
  };

  test('after the section it follows, with all that is in it', () => {
    assert.match(
      put(suggest('\\section{System}', 'Cases & costs', 1)),
      /It solves\.\n\n\\section\{Cases \\& costs\}\n\\section\{Discussion\}/
    );
    assert.match(
      put(suggest('\\subsection{Solvers}', 'Cases', 1)),
      /It solves\.\n\n\\section\{Cases\}\n/
    );
    assert.match(
      put(suggest('\\section{Discussion}', 'Limits', 1)),
      /\\section\{Discussion\}\n\n\\section\{Limits\}\n\\bibliography/
    );
  });

  test('in a section: before its first subsection, or at its end', () => {
    assert.match(
      put(suggest('\\section{System}', 'Maths', 2)),
      /more words\.\n\\subsection\{Maths\}\n\n\\subsection\{Solvers\}/
    );
    assert.match(
      put(suggest('\\section{Introduction}', 'Aims', 2)),
      /Two words\.\n\n\\subsection\{Aims\}\n\\section\{System\}/
    );
  });

  test('before the first section; with none, at the end of the text', () => {
    assert.match(
      put(suggest('\\begin{document}', 'Preface', 1)),
      /\\begin\{document\}\n\\section\{Preface\}\n\n\\section\{Introduction\}/
    );
    const s = { title: 'A', about: '', level: 1 };
    const bare =
      '\\begin{document}\nWords.\n\n\\bibliography{r}\n\\end{document}';
    const t = on('\\begin{document}', 'x', s, bare);
    assert.match(
      put(t, [t], bare),
      /Words\.\n\n\\section\{A\}\n\n\\bibliography/
    );
    assert.equal(put(t, [t], 'Only text.'), 'Only text.\n\n\\section{A}');
  });

  test('chapters are the top headings where there are any', () => {
    const book = '\\begin{document}\n\\chapter{One}\nText.\n\\end{document}';
    const t = (level: number) =>
      on('\\chapter{One}', 'x', { title: 'B', about: '', level }, book);
    const [a, b] = [t(1), t(2)];
    assert.match(put(a, [a], book), /\\chapter\{B\}/);
    assert.match(put(b, [b], book), /\\section\{B\}/);
  });

  test('one after another suggestion goes where that would', () => {
    const cases = suggest('\\subsection{Solvers}', 'Cases', 1);
    const limits = suggest('\\section{System}', 'Limits', 1, cases.id);
    assert.match(
      put(limits, [cases, limits]),
      /It solves\.\n\n\\section\{Limits\}/
    );
  });

  test('its place gone: at the end', () => {
    const lost = suggest('\\section{System}', 'Lost', 1);
    lost.anchor = { start: 0, end: 0, quote: 'x' };
    assert.match(put(lost), /\\section\{Discussion\}\n\n\\section\{Lost\}/);
  });
});

test('a title is one line that LaTeX can set', () => {
  assert.equal(headingLatex('50% of $x$ & C#'), '50\\% of $x$ \\& C\\#');
  assert.equal(
    headingLatex('The \\emph{real} R\\&D'),
    'The \\emph{real} R\\&D'
  );
  assert.equal(titleProblem('Fine {here}'), null);
  for (const bad of ['', '  ', 'a\nb', 'open {', 'shut }{'])
    assert.ok(titleProblem(bad), bad);
});
