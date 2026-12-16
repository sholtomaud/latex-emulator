import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToLatex, htmlOrigin } from './html.ts';
import type { HtmlNode } from './html.ts';

const el = (
  tag: string,
  attrs: Record<string, string> = {},
  ...children: (HtmlNode | string)[]
): HtmlNode => ({
  type: 'element',
  tag,
  attrs,
  children: children.map((c) =>
    typeof c === 'string' ? { type: 'text', value: c } : c
  ),
});
const body = (...children: (HtmlNode | string)[]) =>
  el('body', {}, ...children);

describe('htmlToLatex', () => {
  test('headings, paragraphs and inline styles', () => {
    assert.equal(
      htmlToLatex(
        body(
          el('h1', {}, 'Intro'),
          el(
            'p',
            {},
            'A ',
            el('strong', {}, 'bold'),
            ', ',
            el('em', {}, 'italic'),
            ', ',
            el('u', {}, 'under'),
            ' and ',
            el('code', {}, 'x_1'),
            '.'
          ),
          el('h2', {}, 'Next')
        )
      ),
      '\\section{Intro}\n\nA \\textbf{bold}, \\emph{italic}, \\underline{under} and \\texttt{x\\_1}.\n\n\\subsection{Next}'
    );
  });

  test('Google Docs: styles instead of tags, inside a normal-weight <b>', () => {
    assert.equal(
      htmlToLatex(
        body(
          el(
            'b',
            { id: 'docs-internal-guid-1234', style: 'font-weight:normal;' },
            el(
              'p',
              { dir: 'ltr' },
              el('span', { style: 'font-weight:700;' }, 'Strong'),
              el('span', { style: 'font-weight:400;' }, ' and '),
              el('span', { style: 'font-style:italic;' }, 'slanted')
            ),
            el('br'),
            el('p', {}, el('span', {}, 'Second paragraph.'))
          )
        )
      ),
      '\\textbf{Strong} and \\emph{slanted}\n\nSecond paragraph.'
    );
  });

  test('a heading’s own bold is not repeated', () => {
    assert.equal(
      htmlToLatex(body(el('h2', {}, el('b', {}, 'Methods')))),
      '\\section{Methods}'
    );
  });

  test('lists, nested', () => {
    assert.equal(
      htmlToLatex(
        body(
          el(
            'ul',
            {},
            el('li', {}, 'one'),
            el('li', {}, 'two', el('ol', {}, el('li', {}, 'a')))
          )
        )
      ),
      [
        '\\begin{itemize}',
        '  \\item one',
        '  \\item two',
        '  \\begin{enumerate}',
        '    \\item a',
        '  \\end{enumerate}',
        '\\end{itemize}',
      ].join('\n')
    );
  });

  test('Word: list paragraphs with their typed bullets dropped', () => {
    const item = (n: string, text: string) =>
      el(
        'p',
        {
          class: 'MsoListParagraphCxSpMiddle',
          style: 'mso-list:l0 level1 lfo1',
        },
        el('span', { style: 'mso-list:Ignore' }, `${n}.`, '\u00a0\u00a0'),
        text
      );
    assert.equal(
      htmlToLatex(
        body(
          el('p', { class: 'MsoNormal' }, 'Steps:', el('o:p')),
          item('1', 'First'),
          item('2', 'Second')
        )
      ),
      'Steps:\n\n\\begin{enumerate}\n  \\item First\n  \\item Second\n\\end{enumerate}'
    );
  });

  test('links, line breaks and quotes', () => {
    assert.equal(
      htmlToLatex(
        body(
          el(
            'p',
            {},
            el('a', { href: 'https://x.org/a%20b' }, 'the site'),
            el('br'),
            el('a', { href: 'javascript:alert(1)' }, 'bad')
          ),
          el('blockquote', {}, el('p', {}, '“Quoted”'))
        )
      ),
      "the site (\\url{https://x.org/a\\%20b})\\\\\nbad\n\n\\begin{quote}\n``Quoted''\n\\end{quote}"
    );
  });

  test('tables, with a header row', () => {
    assert.equal(
      htmlToLatex(
        body(
          el(
            'table',
            {},
            el(
              'tbody',
              {},
              el('tr', {}, el('th', {}, 'A'), el('th', {}, 'B')),
              el('tr', {}, el('td', { colspan: '2' }, '50%'))
            )
          )
        )
      ),
      [
        '\\begin{tabular}{ll}',
        '\\hline',
        'A & B \\\\',
        '\\hline',
        '\\multicolumn{2}{l}{50\\%} \\\\',
        '\\hline',
        '\\end{tabular}',
      ].join('\n')
    );
  });

  test('preformatted text is verbatim', () => {
    assert.equal(
      htmlToLatex(body(el('pre', {}, 'a_b\n  {x}'))),
      '\\begin{verbatim}\na_b\n  {x}\n\\end{verbatim}'
    );
  });

  test('KaTeX maths from a chatbot keeps its TeX source', () => {
    const katex = (tex: string, display: boolean) =>
      el(
        'span',
        { class: display ? 'katex-display' : '' },
        el(
          'span',
          { class: 'katex' },
          el(
            'span',
            { class: 'katex-mathml' },
            el(
              'math',
              {},
              el(
                'semantics',
                {},
                el('mrow', {}, 'x'),
                el('annotation', { encoding: 'application/x-tex' }, tex)
              )
            )
          ),
          el('span', { class: 'katex-html', 'aria-hidden': 'true' }, 'x2')
        )
      );
    assert.equal(
      htmlToLatex(
        body(el('p', {}, 'So ', katex('x^2', false), ':'), katex('a+b', true))
      ),
      'So $x^2$:\n\n\\[\na+b\n\\]'
    );
  });

  test('scripts, styles, images and comments leave nothing', () => {
    assert.equal(
      htmlToLatex(
        body(
          el('style', {}, 'p{}'),
          el('script', {}, 'alert(1)'),
          el('p', {}, 'Text', el('img', { src: 'x.png' }))
        )
      ),
      'Text'
    );
  });
});

describe('htmlOrigin', () => {
  test('names the program the HTML came from', () => {
    assert.equal(
      htmlOrigin('<html xmlns:o="urn:schemas-microsoft-com:office:office">'),
      'Word'
    );
    assert.equal(htmlOrigin('<b id="docs-internal-guid-abc">'), 'Google Docs');
    assert.equal(htmlOrigin('<p>hi</p>'), 'the copied page');
  });
});
