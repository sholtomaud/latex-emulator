import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  parseZoom,
  percent,
  readableZoom,
  stepZoom,
  wheelZoom,
  zoomKey,
  zoomScale,
} from './zoom.ts';

describe('zoomScale', () => {
  test('auto fits the page to the pane but never enlarges it', () => {
    assert.strictEqual(zoomScale('auto', 700, 794, 24), 652 / 794);
    assert.strictEqual(zoomScale('auto', 2000, 794, 24), 1);
  });

  test('page width fills the pane, enlarging the page if it must', () => {
    assert.strictEqual(zoomScale('width', 700, 794, 24), 652 / 794);
    assert.strictEqual(zoomScale('width', 1636, 794, 24), 2);
    assert.strictEqual(zoomScale('width', 99999, 794, 24), MAX_ZOOM);
    assert.strictEqual(zoomScale('width', 50, 794, 24), MIN_ZOOM);
  });

  test('page width is 1 while the pane is hidden or unmeasured', () => {
    assert.strictEqual(zoomScale('width', 0, 794, 24), 1);
    assert.strictEqual(zoomScale('width', 700, 0, 24), 1);
  });

  test('text width fills the pane with the text block, margins aside', () => {
    assert.strictEqual(zoomScale('text', 700, 794, 24, 326), 2);
    // The text's width isn't known: the page's.
    assert.strictEqual(zoomScale('text', 1636, 794, 24), 2);
  });

  test('a number is the scale, whatever the pane', () => {
    assert.strictEqual(zoomScale(1.5, 300, 794, 24), 1.5);
  });
});

describe('clampZoom', () => {
  test('keeps a zoom within its limits', () => {
    assert.strictEqual(clampZoom(0.01), MIN_ZOOM);
    assert.strictEqual(clampZoom(99), MAX_ZOOM);
    assert.strictEqual(clampZoom(1.25), 1.25);
  });
});

describe('stepZoom', () => {
  test('goes to the next level from the scale now shown', () => {
    assert.strictEqual(stepZoom(1, 1), 1.1);
    assert.strictEqual(stepZoom(1, -1), 0.9);
    assert.strictEqual(stepZoom(0.82, 1), 0.9);
    assert.strictEqual(stepZoom(0.82, -1), 0.75);
  });

  test('a scale that shows as a level steps past it', () => {
    assert.strictEqual(stepZoom(0.8999, 1), 1);
    assert.strictEqual(stepZoom(1.1001, -1), 1);
  });

  test('stops at the ends', () => {
    assert.strictEqual(stepZoom(MAX_ZOOM, 1), MAX_ZOOM);
    assert.strictEqual(stepZoom(MIN_ZOOM, -1), MIN_ZOOM);
  });
});

describe('wheelZoom', () => {
  test('up (or pinching out) enlarges, down shrinks', () => {
    assert.ok(wheelZoom(1, -5) > 1);
    assert.ok(wheelZoom(1, 5) < 1);
  });

  test('one notch of a mouse wheel is a modest step', () => {
    assert.ok(wheelZoom(1, -120) < 1.3);
    assert.strictEqual(wheelZoom(1, -120), wheelZoom(1, -1000));
  });

  test('stays within the limits', () => {
    assert.strictEqual(wheelZoom(MAX_ZOOM, -100), MAX_ZOOM);
    assert.strictEqual(wheelZoom(MIN_ZOOM, 100), MIN_ZOOM);
  });
});

describe('zoomKey', () => {
  const key = (k: string, mods = {}) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...mods,
  });

  test('Ctrl or ⌘ with +, - and 0', () => {
    assert.strictEqual(zoomKey(key('+', { ctrlKey: true })), 'in');
    // The + key without Shift on a US keyboard.
    assert.strictEqual(zoomKey(key('=', { metaKey: true })), 'in');
    assert.strictEqual(zoomKey(key('-', { ctrlKey: true })), 'out');
    assert.strictEqual(zoomKey(key('0', { metaKey: true })), 'reset');
  });

  test('nothing else', () => {
    assert.strictEqual(zoomKey(key('+')), null);
    assert.strictEqual(zoomKey(key('p', { ctrlKey: true })), null);
    assert.strictEqual(
      zoomKey(key('0', { ctrlKey: true, altKey: true })),
      null
    );
  });
});

describe('readableZoom', () => {
  // A4 in CSS px, and article's text block.
  const at = (pane: number) => readableZoom(pane, 794, 24, 460);

  test('the whole page while it can be read', () => {
    assert.deepStrictEqual(at(900), { zoom: 'auto', scale: 1 });
    assert.strictEqual(at(616).zoom, 'auto');
  });

  test('then the text fills the pane, at 100% at most', () => {
    assert.deepStrictEqual(at(463), { zoom: 'text', scale: 415 / 460 });
    assert.deepStrictEqual(at(540), { zoom: 'text', scale: 1 });
  });
});

describe('parseZoom', () => {
  test('reads back what was remembered', () => {
    for (const zoom of ['auto', 'width', 'text', 1.5] as const)
      assert.strictEqual(parseZoom(String(zoom)), zoom);
  });

  test('anything else is auto, and numbers are clamped', () => {
    for (const bad of [null, '', 'big', 'NaN', '-1', '0', 'Infinity'])
      assert.strictEqual(parseZoom(bad), 'auto');
    assert.strictEqual(parseZoom('50'), MAX_ZOOM);
  });
});

test('percent rounds for display', () => {
  assert.strictEqual(percent(0.8212), '82%');
  assert.strictEqual(percent(1.5), '150%');
});
