import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classLayout } from '../latex/classes/layout.ts';
import { titleGapBp } from './title-gap.ts';

const bp = 72 / 72.27;
const gap = (height: number, ...options: string[]) => {
  const layout = classLayout({ name: 'IEEEtran', options });
  return titleGapBp(height * bp, layout.titleGap!, 12) / bp;
};
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 0.01, `${a} for ${b}`);

test('the space under IEEEtran’s title makes a whole number of lines', () => {
  // The heights pdflatex gives the fixtures' title pages, and the lines.
  near(gap(84.149, 'journal'), 120 - 84.149);
  near(gap(115.229, 'conference'), 132 - 115.229);
  // The nearest would be under the least there may be: a line more.
  near(gap(100, 'conference'), 20);
  near(gap(98.9, 'conference'), 9.1);
});
