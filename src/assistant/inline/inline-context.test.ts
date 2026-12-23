import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSuggestion,
  enough,
  inlineContextAt,
  inlineMessage,
} from './inline-context.ts';

/** The context at the `|` in `marked`. */
function at(marked: string) {
  const offset = marked.indexOf('|');
  return inlineContextAt(marked.replace('|', ''), offset);
}
const P = 'Energy systems transform';

describe('where suggestions are made', () => {
  test('at the end of a line of prose, with the text around it', () => {
    const c = at(`\\section{A}\n${P} |\n\nNext paragraph.`)!;
    assert.equal(c.before, `\\section{A}\n${P} `);
    assert.equal(c.after, '\n\nNext paragraph.');
    assert.equal(c.tail, '');
    assert.equal(at(`${P} ener|`)!.tail, 'ener');
  });

  test('inside a text argument, before its closing brace', () => {
    assert.ok(at(`\\footnote{${P} |}`));
  });

  test('not mid-line, in a new paragraph, or after only a word or two', () => {
    for (const s of [
      `${P} | energy into heat.`,
      `${P}.\n\n|`,
      `${P}.\n\nThe |`,
      `${P}\n|`,
    ])
      assert.equal(at(s), null, s);
  });

  test('not in maths, comments, verbatim, keys or command names', () => {
    for (const s of [
      `${P} $x + |`,
      `${P}\n% ${P} |`,
      `\\begin{verbatim}\n${P} |\n\\end{verbatim}`,
      `${P} \\citep{knuth|}`,
      `${P} \\label{sec:energy-systems|}`,
      `${P} \\sec|`,
      `${P} \\|`,
      '\\usepackage{natbib} |',
    ])
      assert.equal(at(s), null, s);
  });

  test('a long document is cut to the text near the cursor, at a line', () => {
    const line = 'Lorem ipsum dolor sit amet consectetur.\n';
    const c = at(`${line.repeat(500)}${P} |\n${line.repeat(500)}`)!;
    assert.ok(c.before.length <= 3000);
    assert.ok(c.before.startsWith('Lorem'));
    assert.ok(c.after.length <= 800);
  });
});

describe('what is asked', () => {
  test('the text around the cursor, and how to start', () => {
    const m = inlineMessage({
      before: 'The transf',
      after: '',
      tail: 'transf',
    });
    assert.match(m, /<before>\nThe transf<\/before>/);
    assert.match(m, /“transf”/);
    assert.match(
      inlineMessage({ before: 'The ', after: 'x', tail: '' }),
      /<after>\nx<\/after>[\s\S]*next word/
    );
  });
});

describe('cleanSuggestion', () => {
  const clean = (before: string, raw: string) =>
    cleanSuggestion(raw, {
      before,
      after: '',
      tail: /[\p{L}\p{N}'’-]+$/u.exec(before)?.[0] ?? '',
    });

  test('the unfinished word is finished, not repeated', () => {
    assert.equal(
      clean('The transf', 'transformation of energy.'),
      'ormation of energy.'
    );
    assert.equal(clean('The energy', 'energy flows.'), ' flows.');
    assert.equal(clean('The energy', 'flows.'), ' flows.');
    assert.equal(clean('The energy', ' flows.'), ' flows.');
    assert.equal(clean('The energy', ', which flows.'), ', which flows.');
  });

  test('spaces: one between words, none doubled', () => {
    assert.equal(clean('The ', ' energy flows.'), 'energy flows.');
    assert.equal(clean('It ends.', 'Then it starts.'), ' Then it starts.');
    assert.equal(clean('(', 'see above)'), 'see above)');
  });

  test('a repeated run of the author’s words is dropped', () => {
    assert.equal(
      clean('Systems transform energy ', 'Systems transform energy into heat.'),
      'into heat.'
    );
  });

  test('one sentence, on one line, out of its code fence', () => {
    assert.equal(clean('The ', 'flow is slow. It stops.'), 'flow is slow.');
    assert.equal(
      clean('The ', 'flow is\nslow.\n\nNew paragraph'),
      'flow is slow.'
    );
    assert.equal(
      clean('The ', '```latex\nflow is slow.\n```'),
      'flow is slow.'
    );
  });

  test('nothing when it cites, refers, is unbalanced, or is empty', () => {
    for (const raw of [
      'flow \\citep{odum_1996}.',
      'flow in \\ref{fig:a}.',
      'flow \\label{x}',
      'flow \\emph{is',
      'flow} is',
      'flow $x is',
      '  ',
      '"',
    ])
      assert.equal(clean('The ', raw), null, raw);
    assert.equal(clean('The ', 'flow \\emph{is} $x$.'), 'flow \\emph{is} $x$.');
  });

  test('a quoted reply loses its quotes', () => {
    assert.equal(clean('The ', '"flow is slow."'), 'flow is slow.');
  });
});

test('enough: a sentence and the start of the next, a blank line, or too long', () => {
  assert.equal(enough('It flows. T'), true);
  assert.equal(enough('It flows, e.g. in'), false);
  assert.equal(enough('It flows\n\n'), true);
  assert.equal(enough('a'.repeat(401)), true);
});
