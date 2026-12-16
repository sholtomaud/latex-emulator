import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { convertPaste } from './paste.ts';
import type { HtmlNode } from './html.ts';

const p = (text: string): HtmlNode => ({
  type: 'element',
  tag: 'body',
  attrs: {},
  children: [
    {
      type: 'element',
      tag: 'p',
      attrs: {},
      children: [
        {
          type: 'element',
          tag: 'b',
          attrs: {},
          children: [{ type: 'text', value: text }],
        },
      ],
    },
  ],
});

describe('convertPaste', () => {
  test('rich text from Google Docs', () => {
    assert.deepEqual(
      convertPaste({
        types: ['text/html', 'text/plain'],
        text: 'Bold',
        html: '<b id="docs-internal-guid-1"><p><b>Bold</b></p></b>',
        tree: p('Bold'),
      }),
      { latex: '\\textbf{Bold}', from: 'Google Docs' }
    );
  });

  test('Markdown, as plain text', () => {
    assert.deepEqual(
      convertPaste({ types: ['text/plain'], text: '# Hi\n\n**x**' }),
      { latex: '\\section{Hi}\n\n\\textbf{x}', from: 'Markdown' }
    );
  });

  test('a chatbot’s copy button gives Markdown with HTML: the Markdown wins', () => {
    assert.equal(
      convertPaste({
        types: ['text/html', 'text/plain'],
        text: '- a\n- b',
        html: '<ul><li>a</li><li>b</li></ul>',
        tree: p('ignored'),
      })?.from,
      'Markdown'
    );
  });

  test('left to the editor: its own copies, LaTeX, plain text, empty conversions', () => {
    assert.equal(
      convertPaste({
        types: ['text/plain', 'vscode-editor-data', 'text/html'],
        text: '**x**',
        html: '<b>x</b>',
        tree: p('x'),
      }),
      null
    );
    assert.equal(
      convertPaste({
        types: ['text/html', 'text/plain'],
        text: '\\section{A}\n\\begin{itemize}\\item x\\end{itemize}',
        html: '<pre>…</pre>',
        tree: p('x'),
      }),
      null
    );
    assert.equal(
      convertPaste({ types: ['text/plain'], text: 'just words' }),
      null
    );
    // Rich text that converts to exactly the plain text adds nothing.
    assert.equal(
      convertPaste({
        types: ['text/html', 'text/plain'],
        text: 'same',
        html: '<span>same</span>',
        tree: {
          type: 'element',
          tag: 'span',
          attrs: {},
          children: [{ type: 'text', value: 'same' }],
        },
      }),
      null
    );
  });
});
