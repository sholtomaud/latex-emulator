import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDITOR_MIN,
  PREVIEW_MIN,
  clampShare,
  layoutPanes,
  parsePreviewPane,
  shareByKey,
} from './pane-layout.ts';
import type { PaneChoices } from './pane-layout.ts';

const base: PaneChoices = {
  view: 'both',
  previewPinned: true,
  previewShare: 0.5,
  explorerOpen: false,
  assistantOpen: false,
  assistantPinned: true,
  assistantWidth: 352,
};
const at = (width: number, s: Partial<PaneChoices> = {}) =>
  layoutPanes({ ...base, ...s }, width)!;
const docked = { explorer: false, assistant: false, preview: false };

describe('the panes when there is room', () => {
  test('the editor and the preview share what is left', () => {
    const l = at(1280);
    assert.equal(l.columns, '3rem minmax(0, 1fr) 616px');
    assert.deepEqual(l.floating, docked);
  });

  test('every panel has a column, at 1280px too', () => {
    const l = at(1280, { explorerOpen: true, assistantOpen: true });
    assert.equal(l.columns, '3rem 15rem minmax(0, 1fr) 320px 352px');
    assert.deepEqual(l.floating, docked);
  });

  test('the divider gives the preview its share, within both minimums', () => {
    assert.equal(at(1280, { previewShare: 0.25 }).previewWidth, PREVIEW_MIN);
    assert.equal(
      at(1280, { previewShare: 0.9 }).previewWidth,
      1280 - 48 - EDITOR_MIN
    );
    assert.equal(at(1648, { previewShare: 0.6 }).previewWidth, 960);
  });

  test('closed, the editor has it all; the page keeps the width it would have', () => {
    const l = at(1280, { view: 'editor' });
    assert.equal(l.columns, '3rem minmax(0, 1fr)');
    assert.equal(l.previewWidth, 616);
  });

  test('only the page: the preview has it all', () => {
    const l = at(1280, { view: 'preview', assistantOpen: true });
    assert.equal(l.columns, '3rem minmax(0, 1fr) 352px');
    assert.equal(l.previewWidth, 880);
  });
});

describe('the panes when there is not', () => {
  test('the side bar gives way first, then the assistant', () => {
    const all = { explorerOpen: true, assistantOpen: true };
    const l = at(1200, all);
    assert.deepEqual(l.floating, { ...docked, explorer: true });
    assert.equal(l.columns, '3rem minmax(0, 1fr) 400px 352px');
    // Too narrow for the assistant, but not for the side bar.
    assert.deepEqual(at(1000, all).floating, { ...docked, assistant: true });
    assert.deepEqual(at(800, all).floating, {
      ...docked,
      explorer: true,
      assistant: true,
    });
  });

  test('the editor and a pinned preview never go below their minimums', () => {
    for (let width = 769; width < 1700; width += 7)
      for (const explorerOpen of [false, true])
        for (const assistantWidth of [280, 352, 720]) {
          const l = at(width, {
            explorerOpen,
            assistantOpen: true,
            assistantWidth,
          });
          const taken =
            48 +
            (explorerOpen && !l.floating.explorer ? 240 : 0) +
            (l.floating.assistant ? 0 : assistantWidth);
          assert.ok(l.previewWidth >= PREVIEW_MIN, String(width));
          assert.ok(
            width - taken - l.previewWidth >= EDITOR_MIN,
            String(width)
          );
        }
  });

  test('closing the preview makes the room', () => {
    const l = at(1000, {
      view: 'editor',
      explorerOpen: true,
      assistantOpen: true,
    });
    assert.deepEqual(l.floating, docked);
  });

  test('a phone stacks them: no columns', () => {
    assert.equal(layoutPanes(base, 768), null);
  });
});

describe('panels that float', () => {
  test('nothing lies over a pinned preview: the assistant stops at its edge', () => {
    const l = at(1280, { assistantOpen: true, assistantPinned: false });
    assert.equal(l.floating.assistant, true);
    assert.equal(l.assistantRight, 616);
  });

  test('without a pinned preview, the assistant is at the window’s edge', () => {
    const s = { assistantOpen: true, assistantPinned: false };
    assert.equal(at(1280, { ...s, previewPinned: false }).assistantRight, 0);
    assert.equal(at(1280, { ...s, view: 'editor' }).assistantRight, 0);
    assert.equal(at(1280, { ...s, view: 'preview' }).assistantRight, 0);
  });

  test('an unpinned preview lies over the editor, beside the assistant', () => {
    const l = at(1280, { previewPinned: false, assistantOpen: true });
    assert.equal(l.floating.preview, true);
    assert.equal(l.columns, '3rem minmax(0, 1fr) 352px');
    assert.equal(l.previewWidth, 440);
    assert.equal(l.previewRight, 352);
    assert.equal(
      at(1280, { previewPinned: false, view: 'editor' }).floating.preview,
      false
    );
  });
});

describe('the divider', () => {
  test('its keys widen and narrow the preview', () => {
    assert.equal(shareByKey('ArrowLeft', 0.5), 0.52);
    assert.equal(shareByKey('ArrowRight', 0.5), 0.48);
    assert.equal(shareByKey('Home', 0.5), 0.8);
    assert.equal(shareByKey('End', 0.5), 0.2);
    assert.equal(shareByKey('Enter', 0.7), 0.5);
    assert.equal(shareByKey('a', 0.7), null);
  });

  test('a share stays in range', () => {
    assert.equal(clampShare(2), 0.8);
    assert.equal(clampShare(0), 0.2);
    assert.equal(clampShare(NaN), 0.5);
  });
});

describe('what is remembered', () => {
  test('reads it back, with the defaults for anything else', () => {
    assert.deepEqual(
      parsePreviewPane('{"view":"editor","pinned":false,"share":0.4}'),
      { view: 'editor', previewPinned: false, previewShare: 0.4 }
    );
    const defaults = { view: 'both', previewPinned: true, previewShare: 0.5 };
    for (const bad of [null, '', '3', 'null', '{"view":"x","share":"y"}'])
      assert.deepEqual(parsePreviewPane(bad), defaults);
  });
});
