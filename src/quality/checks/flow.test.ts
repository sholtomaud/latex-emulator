import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { flow, parsePoints, reverseOutline, story } from './flow.ts';
import type { Point } from './flow.ts';

const P = (word: string) =>
  `The ${word} paragraph says quite enough for a reader to follow it.`;
const SOURCE = `\\begin{document}
\\begin{abstract}
${P('abstract')}
\\end{abstract}

\\section{Introduction}
${P('first')}

${P('second')}

\\section{A <b> method}
${P('method')}
\\end{document}`;

const point = (opening: string, text: string, over: Partial<Point> = {}) => ({
  opening: opening.slice(0, 80),
  point: text,
  defines: [],
  uses: [],
  ...over,
});
const readings = (...value: Point[]) => [{ check: 'flow', hash: 'a', value }];
const input = (source: string) => ({ source, diagnostics: [] });

describe('the flow check', () => {
  test('sends a section at a time, its paragraphs numbered, with what comes before', () => {
    const [abstract, intro, method] = flow.tasks(input(SOURCE));
    assert.match(abstract.message, /none: the paper starts here/);
    assert.match(intro.message, /<before>\n\\begin\{abstract\}/);
    assert.match(
      intro.message,
      /<section title="Introduction">\n<paragraph n="1">\n\\section[^]*<paragraph n="2">\nThe second/
    );
    assert.ok(SOURCE.startsWith(intro.text, intro.start));
    assert.match(method.message, /<section title="A b method">/);
  });

  test('a long section goes in parts', () => {
    const long = Array.from({ length: 30 }, (_, i) => P(`${i}th`)).join('\n\n');
    assert.deepEqual(
      flow
        .tasks(input(long))
        .map((t) => t.message.match(/<paragraph/g)!.length),
      [12, 12, 6]
    );
    const huge = `${P('big')} ${'More words. '.repeat(700)}`;
    assert.equal(flow.tasks(input(`${huge}\n\n${huge}`)).length, 2);
  });

  test('keeps a point for each paragraph that was sent', () => {
    const [, task] = flow.tasks(input(SOURCE));
    assert.deepEqual(
      parsePoints(
        [
          { n: 2, point: ' Second\n point ', defines: ['GDP', 7], uses: 'x' },
          { n: 9, point: 'Not there.' },
          { n: 1, point: '' },
          null,
        ],
        task
      ),
      [point(P('second'), 'Second point', { defines: ['GDP'] })]
    );
    assert.equal(parsePoints([], task), null);
    assert.equal(parsePoints('x', task), null);
  });
});

describe('the reverse outline', () => {
  const read = readings(
    point(P('second'), 'Says two.', { uses: ['GDP'] }),
    point(`\\section{A <b> method}\n${P('method')}`, 'Says how.', {
      defines: ['GDP'],
    }),
    point('Gone', 'Was cut.')
  );

  test('has the points of the paragraphs still there, by section', () => {
    const outline = reverseOutline(SOURCE, read);
    assert.deepEqual(
      outline.map((p) => [p.title, p.lines.map((l) => l.point)]),
      [
        ['Introduction', ['Says two.']],
        ['A <b> method', ['Says how.']],
      ]
    );
    const [line] = outline[0].lines;
    assert.equal(SOURCE.slice(line.start, line.end), P('second'));
    assert.deepEqual(reverseOutline(SOURCE, undefined), []);
  });

  test('is what the story is checked from, with the parts that promise', () => {
    const [task, ...rest] = story.tasks({ ...input(SOURCE), readings: read });
    assert.deepEqual(rest, []);
    assert.equal(task.whole, true);
    assert.match(
      task.message,
      /<outline>\nIntroduction\n {2}1\. Says two\. \[uses: GDP\]\nA <b> method\n {2}1\. Says how\. \[defines: GDP\]\n<\/outline>/
    );
    assert.match(task.message, /<abstract title="Abstract">\n\\begin/);
    assert.match(task.message, /<introduction title="Introduction">/);
    assert.doesNotMatch(task.message, /The method paragraph/);
    assert.deepEqual(story.tasks({ ...input(P('one')), readings: read }), []);
  });
});
