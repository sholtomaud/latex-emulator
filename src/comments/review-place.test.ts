import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewDock, reviewPlace } from './review-place.ts';
import type { ReviewPlacing } from './review-place.ts';

const base: ReviewPlacing = {
  reviewMargin: true,
  reviewDock: 'auto',
  view: 'both',
  marks: false,
  edge: false,
  editorWidth: 600,
  pageWidth: 600,
};
const at = (s: Partial<ReviewPlacing>) => reviewPlace({ ...base, ...s });

describe('where the comments and changes go (ADR 0094)', () => {
  test('by itself: beside the page while that has marks, else the LaTeX', () => {
    assert.equal(at({}), 'editor');
    assert.equal(at({ marks: true }), 'page');
    assert.equal(at({ marks: true, pageWidth: 500 }), 'editor');
    assert.equal(at({ editorWidth: 500 }), null);
    assert.equal(at({ reviewMargin: false }), null);
  });

  test('with the page closed they are beside the LaTeX, marks or not', () => {
    assert.equal(at({ view: 'editor', marks: true }), 'editor');
    assert.equal(at({ view: 'editor', reviewDock: 'page' }), 'editor');
  });

  test('with only the page showing they are never beside a closed editor', () => {
    assert.equal(at({ view: 'preview' }), null);
    assert.equal(at({ view: 'preview', marks: true }), 'page');
    assert.equal(at({ view: 'preview', reviewDock: 'editor' }), 'page');
  });

  test('pinned, they stay there in a narrower pane too', () => {
    const narrow = { editorWidth: 450, pageWidth: 450 };
    assert.equal(
      at({ ...narrow, reviewDock: 'editor', marks: true }),
      'editor'
    );
    assert.equal(at({ ...narrow, reviewDock: 'page' }), 'page');
    assert.equal(at({ reviewDock: 'page', pageWidth: 300 }), 'editor');
    assert.equal(
      at({ reviewDock: 'editor', editorWidth: 300, pageWidth: 300 }),
      null
    );
  });

  test('at the window’s edge where that has room, else as by itself', () => {
    assert.equal(at({ reviewDock: 'window', edge: true }), 'window');
    assert.equal(at({ reviewDock: 'window' }), 'editor');
    assert.equal(
      at({ reviewDock: 'window', edge: true, reviewMargin: false }),
      null
    );
  });

  test('the remembered place', () => {
    assert.equal(parseReviewDock('window'), 'window');
    assert.equal(parseReviewDock('page'), 'page');
    assert.equal(parseReviewDock('attic'), 'auto');
    assert.equal(parseReviewDock(null), 'auto');
  });
});
