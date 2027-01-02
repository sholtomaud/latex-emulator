import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDITOR_MIN,
  PREVIEW_MIN,
  SIDE_BAR_MAX,
  SIDE_BAR_MIN,
  clampShare,
  clampSideBar,
  layoutPanes,
  makeRoom,
  parsePreviewPane,
  parseSideBar,
  shareByKey,
  sideBarByKey,
} from './pane-layout.ts';
import type { PaneChoices } from './pane-layout.ts';

const base: PaneChoices = {
  view: 'both',
  previewPinned: true,
  previewShare: 0.5,
  explorerOpen: false,
  sideBarWidth: 240,
  assistantOpen: false,
  assistantPinned: true,
  assistantWidth: 352,
  reviewMargin: true,
  reviewDock: 'auto',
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
    assert.equal(l.columns, '3rem 240px minmax(0, 1fr) 320px 352px');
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
    // The assistant first narrows to keep its column (#305).
    const narrow = at(1000, all);
    assert.deepEqual(narrow.floating, { ...docked, explorer: true });
    assert.equal(narrow.columns, '3rem minmax(0, 1fr) 320px 312px');
    // Too narrow for the assistant, but not for the side bar.
    assert.deepEqual(at(960, all).floating, { ...docked, assistant: true });
    assert.deepEqual(at(800, all).floating, {
      ...docked,
      explorer: true,
      assistant: true,
    });
  });

  test('the editor and a pinned preview never go below their minimums', () => {
    for (let width = 769; width < 1700; width += 7)
      for (const explorerOpen of [false, true])
        for (const [assistantWidth, sideBarWidth] of [
          [280, 240],
          [352, 600],
          [720, 400],
        ]) {
          const l = at(width, {
            explorerOpen,
            sideBarWidth,
            assistantOpen: true,
            assistantWidth,
          });
          const taken =
            48 +
            (explorerOpen && !l.floating.explorer ? l.sideBarWidth : 0) +
            (l.floating.assistant ? 0 : Number(/(\d+)px$/.exec(l.columns)![1]));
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

describe('the preview in its own window (#306)', () => {
  test('the editor has its room, whatever was chosen before', () => {
    for (const view of ['both', 'preview'] as const)
      assert.equal(
        at(1000, { view, previewOut: true }).columns,
        '3rem minmax(0, 1fr)'
      );
    const unpinned = { previewOut: true, previewPinned: false };
    assert.deepEqual(at(1000, unpinned).floating, docked);
  });
});

describe('the side bar and the assistant together (#305)', () => {
  const both = { ...base, explorerOpen: true, assistantOpen: true };
  test('where both can’t have a column, the one opened takes its place', () => {
    for (const assistantPinned of [true, false]) {
      const s = { ...both, assistantPinned };
      assert.deepEqual(makeRoom(s, 'explorer', 977), { assistantOpen: false });
      assert.deepEqual(makeRoom(s, 'assistant', 977), { explorerOpen: false });
    }
  });

  test('otherwise both stay, as do the drawers of a phone', () => {
    assert.deepEqual(makeRoom(both, 'explorer', 1280), {});
    assert.deepEqual(makeRoom(both, 'explorer', 600), {});
    const closed = { ...both, view: 'editor' as const };
    assert.deepEqual(makeRoom(closed, 'explorer', 977), {});
    assert.deepEqual(
      makeRoom({ ...both, assistantOpen: false }, 'explorer', 977),
      {}
    );
  });
});

describe('the side bar’s width', () => {
  test('as wide as it was dragged, where there is room', () => {
    const l = at(1700, { explorerOpen: true, sideBarWidth: 420 });
    assert.equal(l.sideBarWidth, 420);
    assert.equal(l.columns, '3rem 420px minmax(0, 1fr) 616px');
  });

  test('narrower where the editor and the preview need the room', () => {
    const open = { explorerOpen: true, sideBarWidth: 600 };
    const l = at(1100, open);
    assert.deepEqual(l.floating, docked);
    assert.equal(l.sideBarWidth, 1100 - 48 - EDITOR_MIN - PREVIEW_MIN);
    assert.equal(l.previewWidth, PREVIEW_MIN);
    // With the assistant too, down to its minimum before it floats.
    const both = { ...open, assistantOpen: true };
    assert.equal(at(1280, both).sideBarWidth, SIDE_BAR_MIN);
    assert.equal(at(1208, both).sideBarWidth, SIDE_BAR_MIN);
    assert.equal(at(1207, both).floating.explorer, true);
  });

  test('floating, it stops at a pinned preview', () => {
    const l = at(900, { explorerOpen: true, sideBarWidth: 600 });
    assert.equal(l.floating.explorer, true);
    assert.equal(l.sideBarWidth, 900 - 48 - l.previewWidth);
  });

  test('its keys widen and narrow it, within its limits', () => {
    assert.equal(sideBarByKey('ArrowRight', 300), 316);
    assert.equal(sideBarByKey('ArrowLeft', 300), 284);
    assert.equal(sideBarByKey('ArrowLeft', 245), SIDE_BAR_MIN);
    assert.equal(sideBarByKey('Home', 300), SIDE_BAR_MIN);
    assert.equal(sideBarByKey('End', 300), SIDE_BAR_MAX);
    assert.equal(sideBarByKey('a', 300), null);
    assert.equal(clampSideBar(NaN), SIDE_BAR_MIN);
    assert.equal(clampSideBar(333.4), 333);
  });

  test('it is remembered; anything unreadable is the default', () => {
    assert.equal(parseSideBar('420'), 420);
    assert.equal(parseSideBar('9999'), SIDE_BAR_MAX);
    for (const bad of [null, '', 'wide'])
      assert.equal(parseSideBar(bad), SIDE_BAR_MIN);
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

describe('pinned comments and changes (ADR 0094)', () => {
  test('at the window’s edge they have a column after everything else', () => {
    const l = at(1648, { reviewDock: 'window', assistantOpen: true });
    assert.equal(l.columns, '3rem minmax(0, 1fr) 488px 352px 272px');
    assert.equal(l.reviewAtEdge, true);
    assert.equal(l.previewRight, 352 + 272);
    assert.equal(l.assistantRight, 488 + 272);
  });

  test('the other panels give way to them; hidden, they take nothing', () => {
    const all = { explorerOpen: true, reviewDock: 'window' } as const;
    assert.equal(
      at(1100, { ...all, reviewDock: 'auto' }).floating.explorer,
      false
    );
    assert.equal(at(1100, all).floating.explorer, true);
    assert.equal(at(1100, all).reviewAtEdge, true);
    const hidden = at(1100, { ...all, reviewMargin: false });
    assert.equal(hidden.reviewAtEdge, false);
    assert.deepEqual(
      hidden,
      at(1100, { explorerOpen: true, reviewMargin: false })
    );
  });

  test('without room for a column there is none', () => {
    const l = at(850, { reviewDock: 'window' });
    assert.equal(l.reviewAtEdge, false);
    assert.deepEqual(l, at(850));
    assert.equal(
      at(850, { reviewDock: 'window', view: 'editor' }).reviewAtEdge,
      true
    );
  });

  test('beside a pane, that pane keeps room for them and its text', () => {
    assert.equal(
      at(1100, { reviewDock: 'page', previewShare: 0.2 }).previewWidth,
      536
    );
    const beside = at(1100, { reviewDock: 'editor', previewShare: 0.8 });
    assert.equal(1100 - 48 - beside.previewWidth, 536);
    // The pane is closed: they are beside the other.
    assert.equal(
      at(1100, { reviewDock: 'page', view: 'editor', explorerOpen: true })
        .floating.explorer,
      false
    );
    assert.deepEqual(at(900, { reviewDock: 'page' }), at(900));
  });
});
