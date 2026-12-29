import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spinOutSigns } from './spin-out.ts';

const doc = (body: string) =>
  `\\documentclass{article}\\begin{document}${body}\\end{document}`;

test('sentences on something made, or a patent, are quoted', () => {
  assert.deepEqual(
    spinOutSigns(
      doc(
        'Peat is wet. We developed a low-cost sensor for soil moisture. It works. The coating is patented.\n\nOur results show growth.'
      )
    ),
    [
      'We developed a low-cost sensor for soil moisture.',
      'The coating is patented.',
    ]
  );
});

test('at most three, and none for an ordinary paper', () => {
  const made = 'We built a new device. ';
  assert.equal(spinOutSigns(doc(made.repeat(5))).length, 3);
  assert.deepEqual(spinOutSigns(doc('We study peat. $x=1$')), []);
});
