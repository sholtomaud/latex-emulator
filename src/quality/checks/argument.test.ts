import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { argument, argumentSteps, parseSteps } from './argument.ts';
import type { Step } from './argument.ts';

const A = 'Fertiliser makes farms grow.';
const B = 'Farms with fertiliser are\nlarger than the others.';
const C = 'So every farm should use it, whatever the cost.';
const SOURCE = `\\section{Method}
We measured forty farms with a long tape in the spring.

\\section{Results}
${B} ${A} ${C}`;
const step = (conclusion: string, premises: string[], assumes: string[] = []) =>
  ({ conclusion, premises, assumes }) satisfies Step;
const readings = (...value: Step[]) => [
  { check: 'argument', hash: 'a', value },
];

describe('the argument check', () => {
  test('reads a section at a time, with what the ones before it say', () => {
    const [method, results] = argument.tasks({
      source: SOURCE,
      diagnostics: [],
      readings: [
        {
          check: 'flow',
          hash: 'b',
          value: [
            {
              opening: SOURCE.slice(0, 80).split('\n\n')[0],
              point: 'Farms were measured.',
              defines: [],
              uses: [],
            },
          ],
        },
      ],
    });
    assert.doesNotMatch(method.message, /<earlier>/);
    assert.match(
      results.message,
      /^<earlier>\n- Farms were measured\.\n<\/earlier>\n\n<section title="Results">\n<paragraph n="1">/
    );
  });

  test('keeps the steps that are in the text', () => {
    const task = { start: 0, text: SOURCE, message: '' };
    const b = B.replace('\n', ' ');
    assert.deepEqual(
      parseSteps(
        [
          {
            conclusion: A,
            premises: [b, 'Not there.', 3],
            assumes: [' x\n y'],
          },
          { conclusion: 'Not there.', premises: [A] },
          { conclusion: C, premises: ['Not there.'] },
          null,
        ],
        task
      ),
      [step(A, [B], ['x y'])]
    );
    assert.equal(parseSteps({}, task), null);
  });
});

describe('argumentSteps', () => {
  test('in the order of the text, without those that are gone', () => {
    const steps = argumentSteps(
      SOURCE,
      readings(
        step(C, [A], ['It costs nothing.']),
        step(A, [B]),
        step('?', [A])
      )
    );
    assert.deepEqual(
      steps.map((s) => [SOURCE.slice(s.start, s.end), s.circular]),
      [
        [A, false],
        [C, false],
      ]
    );
    assert.deepEqual(argumentSteps(SOURCE, undefined), []);
  });

  test('finds a circle, however many steps it takes', () => {
    const circular = (...s: Step[]) =>
      argumentSteps(SOURCE, readings(...s)).map((x) => x.circular);
    assert.deepEqual(circular(step(A, [A])), [true]);
    assert.deepEqual(
      // The last rests on a circle, but isn't part of it.
      circular(step(B, [A]), step(A, ['FARMS with fertiliser']), step(C, [A])),
      [true, true, false]
    );
  });
});
