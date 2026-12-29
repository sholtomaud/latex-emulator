import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { articleGeometry, classOptions } from '../latex/classes/article.ts';
import { pageTextCss } from './page-text.ts';

const g = articleGeometry(classOptions([]));

describe('pageTextCss', () => {
  test('a running head sits \\headsep above the text, and not on page 1', () => {
    const css = pageTextCss(
      [
        {
          on: 'left',
          slot: 'top-left',
          folio: true,
          size: 'small',
          baseline: 'head',
          width: 20,
        },
        {
          on: 'left',
          slot: 'top-right',
          text: 'A "quoted" title',
          size: 'small',
          baseline: 'head',
          align: 'left',
        },
      ],
      g
    );
    assert.match(
      css,
      /@page :left \{\n {2}@top-left \{\n {4}content: counter\(page\);/
    );
    assert.match(css, /width: 19\.9253pt/);
    assert.match(css, /content: "A \\"quoted\\" title";/);
    assert.match(css, /vertical-align: bottom; padding-bottom: /);
    // \thispagestyle{empty} on the first.
    assert.match(css, /@page :first \{\n {2}@top-left \{\n {4}content: none;/);
    assert.match(css, /@top-right \{\n {4}content: none;/);
  });
  test('a footer on every page, and what the first has instead', () => {
    const css = pageTextCss(
      [
        {
          on: 'all',
          slot: 'bottom-center',
          text: 'Page ',
          folio: true,
          size: 'normalsize',
          baseline: 'foot',
        },
        {
          on: 'first',
          slot: 'bottom-center',
          size: 'footnotesize',
          baseline: 'foot',
          italic: true,
        },
      ],
      g
    );
    assert.match(
      css,
      /^@page \{\n {2}@bottom-center \{\n {4}content: "Page " counter\(page\);/
    );
    assert.match(css, /vertical-align: top; padding-top: /);
    assert.match(css, /text-align: center;/);
    assert.match(
      css,
      /@page :first \{\n {2}@bottom-center \{\n {4}content: "";/
    );
    assert.match(css, /font-style: italic;/);
    assert.doesNotMatch(css, /content: none/);
  });
});
