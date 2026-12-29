import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serialize } from '../hnode.ts';
import { renderDocument } from '../render-document.ts';

const render = (body: string, options = 'acmsmall', preamble = '') =>
  renderDocument(
    `\\documentclass[${options}]{acmart}${preamble}\\begin{document}${body}\\end{document}`,
    { today: new Date(2026, 11, 28) }
  );
const html = (...args: Parameters<typeof render>) =>
  serialize(render(...args).tree);
const has = (out: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(out.includes(p), `${p}\nin ${out}`);
};
const AUTHORS = String.raw`\title{T}
\author{Ada}\authornote{Equal.}\email{a@x.org}\affiliation{\institution{U}\city{C}\country{K}}
\author{Bo}\authornotemark[1]
\author{Cy}\affiliation{\department{D}\institution{V}\country{L}}`;

describe('acmart', () => {
  test('the fixtures have nothing the emulator doesn’t know', () => {
    for (const name of ['journal', 'conference', 'manuscript'])
      assert.deepStrictEqual(
        renderDocument(
          readFileSync(`fixtures/acm-${name}/input.tex`, 'utf8')
        ).diagnostics.filter((d) => d.source !== 'ref'),
        [],
        name
      );
  });
  test('a journal’s authors, one line for each place', () => {
    const out = html(`${AUTHORS}\\maketitle`);
    has(
      out,
      '<span class="acm-name uppercase">Ada<sup>∗</sup>,</span> U, K',
      '<span class="acm-name uppercase">Bo<sup>∗</sup> and Cy,</span> V, L',
      '<p class="thanks"><sup>∗</sup>Equal.</p>',
      'Authors’ addresses: Ada, a@x.org, U, C, K; Bo; Cy, D, V, L.'
    );
  });
  test('a conference’s are in boxes, with headings over the rest', () => {
    const out = html(
      `${AUTHORS}\\begin{abstract}A.\\end{abstract}\\keywords{k}\\ccsdesc[500]{G~A}\\ccsdesc[300]{G~B}\\ccsdesc{H}\\maketitle`,
      'sigconf'
    );
    has(
      out,
      'groups-2',
      '<div class="fm-line acm-affiliation">a@x.org</div>',
      '<div class="fm-line acm-affiliation">C, K</div>',
      '<h2 class="section">Abstract</h2>',
      '<h2 class="section">CCS Concepts</h2>',
      '<span class="bf">A</span>; <span class="it">B</span>; ',
      '<span class="bf">H</span>.',
      '<h2 class="section">Keywords</h2>',
      'ACM, New York, NY, USA, ?? pages.'
    );
    assert.doesNotMatch(out, /addresses:/);
  });
  test('without names: the anonymous option', () => {
    for (const [options, name] of [
      ['acmsmall,anonymous', '<span class="acm-name uppercase">Anonymous'],
      ['sigconf,anonymous', '<div class="fm-line acm-name">Anonymous'],
    ]) {
      const { tree, pageText } = render(
        `${AUTHORS}\\acmSubmissionID{7}\\maketitle\\begin{acks}Bo helped.\\end{acks}\\begin{anonsuppress}Secret.\\end{anonsuppress}`,
        options
      );
      const out = serialize(tree);
      has(out, name);
      assert.doesNotMatch(out, /Ada|Bo |Secret/);
      assert.ok(pageText!.some((t) => t.text === 'Anon. Submission Id: 7'));
    }
  });
  test('the notes at the end: thanks, permission, and other copies', () => {
    const tail = (options: string, preamble = '') =>
      html(`${AUTHORS}\\maketitle`, options, preamble).split('footnotes')[1];
    has(
      tail('acmsmall', '\\thanks{Paid by X.}\\authorsaddresses{Here.}'),
      'Paid by X.',
      '<p class="thanks">Here.</p>',
      'Permission to make digital',
      '© 2026 Copyright held by the owner/author(s). Publication rights licensed to ACM.'
    );
    has(tail('manuscript'), 'Manuscript submitted to ACM');
    has(
      tail('acmsmall,authorversion'),
      'the author’s version of the work',
      'https://doi.org/'
    );
    assert.doesNotMatch(tail('acmsmall,nonacm'), /ACM|Permission/);
    has(
      tail('sigconf', '\\setcopyright{none}\\acmISBN{1}'),
      '2026. ACM ISBN 1'
    );
  });
  test('the running heads of each format', () => {
    const heads = (options: string, preamble = '') =>
      render(`${AUTHORS}\\maketitle`, options, preamble).pageText!.map(
        (t) => `${t.on} ${t.slot}: ${t.text ?? ''}${t.folio ? '#' : ''}`
      );
    assert.ok(heads('acmsmall').includes('left top-right: Ada, Bo, and Cy'));
    assert.ok(
      heads('manuscript').includes(
        'right bottom-right: Manuscript submitted to ACM'
      )
    );
    assert.ok(!heads('manuscript,nonacm').join().includes('submitted'));
    const conf = heads(
      'sigconf',
      '\\acmConference[C]{Conf}{May}{Here}\\settopmatter{printfolios=true}\\renewcommand{\\shortauthors}{A. et al.}'
    );
    assert.ok(conf.includes('left top-left: C, May, Here'), conf.join('\n'));
    assert.ok(conf.includes('left top-right: A. et al.'));
    assert.ok(conf.some((x) => x.includes('bottom-center')));
  });
  test('in the text: thanks, dates, sponsors, and parts for some copies', () => {
    const out = html(String.raw`\title{T}\maketitle
\begin{acks}By \grantsponsor{1}{NSF}{https://nsf.gov} \grantnum{1}{42}.\end{acks}
\received{1 May}\received{2 May}
\begin{screenonly}On screen.\end{screenonly}\begin{printonly}Printed.\end{printonly}\begin{anonsuppress}Shown.\end{anonsuppress}`);
    has(
      out,
      'Acknowledgments',
      'By NSF',
      '42.',
      'Received 1 May 2026'.slice(0, 14),
      'revised 2 May',
      'Printed.',
      'Shown.'
    );
    assert.doesNotMatch(out, /On screen/);
  });
  test('a teaser is a figure across the page', () => {
    has(
      html(
        '\\title{T}\\author{A}\\begin{teaserfigure}\\caption{Look.}\\Description{A bay.}\\end{teaserfigure}\\maketitle',
        'sigconf'
      ),
      'class="float figure teaser"',
      'Look.'
    );
  });
  test('ACM’s bibliography, from its own style', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    const out = serialize(
      renderDocument(read('fixtures/acm-manuscript/input.tex'), {
        bibFiles: { refs: read('fixtures/acm-manuscript/refs.bib') },
        bstStyles: {
          'ACM-Reference-Format': read(
            'src/assets/bst/ACM-Reference-Format.bst'
          ),
        },
      }).tree
    );
    has(out, 'Ulgiati. 1997. ', 'Emergy-based indices and ratios.', '[1–3]');
    has(out, '>https://doi.org/10.1000/182</span>');
    const eprint = (o: string) =>
      html(
        `\\begin{thebibliography}{1}\\bibitem{a}\\showeprint${o}{2401.1}\\showISBNx{9}\\end{thebibliography}`
      );
    has(eprint('[arxiv]'), 'arXiv:2401.1');
    has(eprint('[HAL]'), 'HAL:2401.1');
    assert.doesNotMatch(eprint(''), /9<|9 </);
  });
  // Sorted either way, as pdflatex prints them.
  test('\\citestyle and \\setcitestyle', () => {
    const cite = (style: string) =>
      html(
        `${style}\\citep{b,a}\\begin{thebibliography}{2}\\bibitem[Li(2001)]{a}A.\\bibitem[Bo(2002)]{b}B.\\end{thebibliography}`
      );
    has(cite(''), '[1, 2]');
    has(cite('\\citestyle{acmauthoryear}'), '[Li 2001; Bo 2002]');
    has(cite('\\setcitestyle{round,nosort,nocompress}'), '(2, 1)');
  });
});
