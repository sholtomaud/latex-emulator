import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ScrollLock } from './scroll-lock.ts';
import type { ScrollView } from './scroll-lock.ts';
import type { Place } from './scroll-map.ts';

/** A view that scrolls to whole pixels and tells the lock, like a browser. */
function view(content: number, viewport: number) {
  const v = {
    at: 0,
    moves: 0,
    content,
    shown: viewport,
    top: () => v.at,
    extent: () => ({ content: v.content, viewport: v.shown }),
    setTop(y: number) {
      v.moves++;
      v.at = Math.round(y);
    },
  };
  return v satisfies ScrollView;
}

/** The page has a figure: 300px more than the editor, after offset 50. */
const PLACES: Place[] = [0, 50, 51, 100].map((offset) => ({
  offset,
  editor: offset * 10,
  page: offset * 10 + (offset > 50 ? 300 : 0),
}));

function setUp(on = true) {
  const prefs = new Map<string, string>(on ? [['scroll-lock', 'true']] : []);
  let measured = 0;
  const state = { places: PLACES as Place[] | null };
  const lock = new ScrollLock({
    places: () => {
      measured++;
      return state.places;
    },
    readPref: (k) => prefs.get(k) ?? null,
    writePref: (k, v) => prefs.set(k, v),
  });
  const editor = view(1000, 200);
  const page = view(1300, 200);
  lock.attach('editor', editor);
  lock.attach('page', page);
  const scroll = (side: 'editor' | 'page', to: number) => {
    (side === 'editor' ? editor : page).at = to;
    lock.scrolled(side);
  };
  return {
    lock,
    editor,
    page,
    prefs,
    state,
    scroll,
    measured: () => measured,
  };
}

describe('locking the scrolling together (ADR 0093)', () => {
  test('either brings the other to the same place', () => {
    const { editor, page, scroll } = setUp();
    scroll('editor', 400);
    assert.equal(page.at, 400);
    scroll('editor', 600);
    assert.equal(page.at, 900);
    lastly(() => scroll('page', 300), editor, 300);
    scroll('editor', 800);
    assert.equal(page.at, 1100);
    scroll('editor', 0);
    assert.equal(page.at, 0);
  });
  function lastly(act: () => void, v: { at: number }, want: number) {
    act();
    assert.equal(v.at, want);
  }

  test('the scroll it causes moves nothing back', () => {
    const { editor, page, scroll, lock } = setUp();
    scroll('editor', 333);
    assert.equal(page.moves, 1);
    // The browser reports the page's scroll, late and perhaps twice.
    lock.scrolled('page');
    lock.scrolled('page');
    assert.equal(editor.moves, 0);
    // The reader then scrolls the page a little.
    scroll('page', page.at + 2);
    assert.equal(editor.moves, 1);
  });

  test('off, nothing moves; the choice is remembered', () => {
    const { lock, page, prefs, scroll } = setUp(false);
    scroll('editor', 400);
    assert.equal(page.moves, 0);
    assert.equal(lock.store.getState().passage, null);
    lock.toggle();
    assert.equal(prefs.get('scroll-lock'), 'true');
    // Turned on, the page comes to where the editor is.
    assert.equal(page.at, 400);
    lock.toggle();
    assert.equal(prefs.get('scroll-lock'), 'false');
    scroll('editor', 100);
    assert.equal(page.at, 400);
    assert.equal(lock.store.getState().passage, null);
  });

  test('the passage in view, from the view being scrolled', () => {
    const { lock, scroll } = setUp();
    scroll('editor', 400);
    assert.deepEqual(lock.store.getState().passage, { start: 40, end: 60 });
    scroll('page', 810);
    assert.deepEqual(lock.store.getState().passage, { start: 51, end: 71 });
  });

  test('measured once, and again after the page is drawn anew', () => {
    const { lock, page, state, scroll, measured } = setUp();
    scroll('editor', 400);
    scroll('editor', 410);
    assert.equal(measured(), 1);
    state.places = PLACES.map((p) => ({ ...p, page: p.page * 2 }));
    page.content = 2600;
    lock.changed();
    assert.equal(measured(), 2);
    // The page follows the editor, and the editor never moves for it.
    assert.equal(page.at, 820);
  });

  test('a page drawn anew never moves the editor', () => {
    const { lock, editor, scroll } = setUp();
    scroll('page', 400);
    const { moves } = editor;
    lock.changed();
    assert.equal(editor.moves, moves);
  });

  test('not measurable yet, closed, or only one view: nothing moves', () => {
    const { lock, page, state, scroll } = setUp();
    state.places = null;
    scroll('editor', 400);
    assert.equal(page.moves, 0);
    state.places = PLACES;
    page.shown = 0;
    scroll('editor', 410);
    assert.equal(page.moves, 0);
    page.shown = 200;
    lock.changed();
    assert.equal(page.at, 410);
    const alone = new ScrollLock({
      places: () => PLACES,
      readPref: () => 'true',
      writePref: () => {},
    });
    alone.attach('editor', view(1000, 200));
    alone.scrolled('editor');
    alone.changed();
    assert.equal(alone.store.getState().passage, null);
  });
});
