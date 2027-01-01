import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { convert, readingLine, rising, scrollFor } from './scroll-map.ts';

describe('matching two views of one text by its places (ADR 0093)', () => {
  test('the reading line is the top, and slides to the foot at the end', () => {
    const view = { content: 1000, viewport: 200 };
    assert.equal(readingLine(0, view), 0);
    assert.equal(readingLine(500, view), 500);
    assert.equal(readingLine(800, view), 1000);
    // It is found again from either part.
    for (const top of [0, 300, 600, 650, 799, 800])
      assert.ok(Math.abs(scrollFor(readingLine(top, view), view) - top) < 1e-9);
  });

  test('a view that scrolls less than its height, or not at all', () => {
    const short = { content: 250, viewport: 200 };
    assert.equal(readingLine(0, short), 0);
    assert.equal(readingLine(50, short), 250);
    assert.equal(scrollFor(125, short), 25);
    const fits = { content: 100, viewport: 200 };
    assert.equal(readingLine(0, fits), 0);
    assert.equal(scrollFor(80, fits), 0);
  });

  test('between two places it goes in proportion, either way', () => {
    const pairs = [
      { from: 0, to: 0 },
      { from: 100, to: 500 },
      { from: 200, to: 600 },
    ];
    assert.equal(convert(pairs, 50), 250);
    assert.equal(convert(pairs, 100), 500);
    assert.equal(convert(pairs, 150), 550);
    assert.equal(convert(pairs, -5), 0);
    assert.equal(convert(pairs, 999), 600);
    assert.equal(convert([], 5), 0);
  });

  test('several lines at one height', () => {
    const pairs = [
      { from: 0, to: 0 },
      { from: 10, to: 40 },
      { from: 10, to: 60 },
      { from: 20, to: 80 },
    ];
    assert.equal(convert(pairs, 10), 40);
    assert.equal(convert(pairs, 15), 70);
  });

  test('places the page sets elsewhere, such as footnotes, are left out', () => {
    const at = (offset: number, editor: number, page: number) => ({
      offset,
      editor,
      page,
    });
    const body = [at(0, 0, 0), at(10, 10, 20), at(30, 30, 40), at(40, 40, 60)];
    assert.deepEqual(rising([...body, at(20, 20, 900)]), body);
    assert.deepEqual(rising([]), []);
  });
});
