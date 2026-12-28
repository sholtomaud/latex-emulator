import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPack, mainPages } from './check-pack.ts';
import type { PackInput } from './check-pack.ts';
import type { SubmissionPack } from './pack.ts';

const png = new Uint8Array(
  readFileSync('fixtures/figure-basic/images/plot.png')
);
const BARE: SubmissionPack = {
  id: 'test',
  name: 'Test',
  group: 'Journals',
  url: 'https://example.org/guide',
  read: 'December 2026',
  upload: 'Upload it.',
  sections: [],
  coverLetter: false,
};
const check = (
  pack: Partial<SubmissionPack>,
  source: string,
  input: Partial<PackInput> = {}
) =>
  checkPack(
    { ...BARE, ...pack },
    { name: 'P', source, bibFiles: {}, images: [], bstStyles: {}, ...input }
  );
const codes = (...args: Parameters<typeof check>) =>
  check(...args).map((f) => `${f.severity} ${f.code}`);
const doc = (body: string, preamble = '', cls = '{article}') =>
  `\\documentclass${cls}${preamble}\\begin{document}${body}\\end{document}`;
const words = (n: number) => 'word '.repeat(n);

describe('checkPack: what any pdflatex submission needs', () => {
  test('nothing to say about a plain document', () => {
    assert.deepStrictEqual(check({}, doc('Hello. \\today % note\n')), []);
  });
  test('compile problems, without arXiv’s own rules', () => {
    const found = check({}, doc('\\input{a} \\ref{x} \\begin{itemize}'));
    const got = found.map((f) => f.code);
    assert.ok(got.includes('pack/other-files'));
    assert.ok(got.includes('ref/undefined-reference'));
    assert.ok(got.some((c) => c.startsWith('syntax/')));
    assert.ok(found.every((f) => !/arXiv/.test(f.message)));
  });
});

describe('checkPack: abstract, keywords and highlights', () => {
  const abstract = { maxWords: 5, over: 'error', why: 'Because.' } as const;
  const abs = (n: number) => doc(`\\begin{abstract}${words(n)}\\end{abstract}`);
  test('an abstract over the limit, and none at all', () => {
    assert.deepStrictEqual(codes({ abstract }, abs(5)), []);
    const [long] = check({ abstract }, abs(6));
    assert.strictEqual(long.severity, 'error');
    assert.strictEqual(long.code, 'pack/long-abstract');
    assert.match(long.message, /6 words.*at most 5.*Because\./);
    assert.ok(long.range);
    assert.deepStrictEqual(codes({ abstract }, doc('x')), [
      'error pack/no-abstract',
    ]);
  });
  test('keywords: none, and too many', () => {
    const keywords = { max: 2 };
    const list = (k: string) => doc(`\n\nKeywords: ${k}\n\nx`);
    assert.deepStrictEqual(codes({ keywords }, list('a, b')), []);
    assert.deepStrictEqual(codes({ keywords }, list('a, b, c')), [
      'warning pack/keywords',
    ]);
    assert.deepStrictEqual(codes({ keywords }, doc('x')), [
      'warning pack/keywords',
    ]);
  });
  test('highlights: none, too few, and one too long', () => {
    const highlights = { min: 2, max: 3, maxCharacters: 10 };
    const list = (...items: string[]) =>
      doc(
        `\\begin{highlights}${items.map((i) => `\\item ${i}`).join(' ')}\\end{highlights}`
      );
    const of = (source: string) =>
      check({ highlights }, source).filter((f) => f.code.includes('highl'));
    assert.deepStrictEqual(of(list('One', 'Two')), []);
    assert.match(of(doc('x'))[0].message, /2 to 3/);
    assert.match(of(list('One'))[0].message, /has 1/);
    const [long] = of(list('One', 'Eleven char'));
    assert.strictEqual(long.severity, 'error');
    assert.match(long.message, /11 characters.*at most 10/);
  });
});

describe('checkPack: sections', () => {
  const funding = {
    name: 'Funding',
    match: /^funding/i,
    missing: 'warning',
    why: 'Say who paid.',
    text: 'This research received no grant.',
  } as const;
  test('a missing section, with the text to add before the references', () => {
    const source = doc('Hi.\n\\bibliographystyle{plain}\n\\bibliography{r}');
    const found = check({ sections: [funding] }, source);
    const f = found.find((x) => x.code === 'pack/section')!;
    assert.match(f.message, /no “Funding” section. Say who paid\./);
    const { edit } = f.fix!;
    assert.strictEqual(edit.start, edit.end);
    assert.match(
      source.slice(0, edit.start) + edit.text + source.slice(edit.end),
      /Hi\.\n\n?\\section\*\{Funding\}\nThis research received no grant\.\n\n\\bibliographystyle/
    );
  });
  test('without a bibliography the text goes before \\end{document}', () => {
    const source = doc('Hi.');
    const { edit } = check({ sections: [funding] }, source)[0].fix!;
    assert.strictEqual(edit.start, source.indexOf('\\end{document}'));
  });
  test('present as a section, a paragraph heading or an environment', () => {
    const sections = [{ ...funding, env: 'ack' }];
    for (const body of [
      '\\section*{Funding sources}None.',
      '\\paragraph{Funding.} None.',
      '\\begin{ack}Us.\\end{ack}',
    ])
      assert.deepStrictEqual(
        codes({ sections }, doc(body)).filter((c) => /pack/.test(c)),
        [],
        body
      );
  });
  test('an empty section still needs writing', () => {
    assert.deepStrictEqual(
      codes({ sections: [funding] }, doc('\\section{Funding}\\section{B}b')),
      ['warning pack/empty-section']
    );
  });
  test('limits on a section’s words and characters', () => {
    const sections = [{ ...funding, maxWords: 3, maxCharacters: 9 }];
    assert.deepStrictEqual(
      codes({ sections }, doc('\\section{Funding}a b c')),
      []
    );
    const found = check({ sections }, doc('\\section{Funding}aaa bbb ccc d'));
    assert.deepStrictEqual(
      found.map((f) => f.code),
      ['pack/long-section', 'pack/long-section']
    );
    assert.match(found[0].message, /4 words.*at most 3/);
    assert.match(found[1].message, /13 characters.*at most 9/);
  });
});

describe('checkPack: class, style and figures', () => {
  test('a class the venue prefers', () => {
    const cls = {
      name: 'elsarticle',
      severity: 'info',
      message: 'Fine as it is.',
    } as const;
    assert.deepStrictEqual(codes({ class: cls }, doc('x')), [
      'info pack/class',
    ]);
    assert.deepStrictEqual(
      codes({ class: cls }, doc('x', '', '{elsarticle}')),
      []
    );
  });
  test('the venue’s style file: missing, last year’s, this year’s', () => {
    const style = { family: /^icml20\d\d$/, package: 'icml2027' };
    assert.deepStrictEqual(codes({ style }, doc('x')), ['error pack/style']);
    const old = check({ style }, doc('x', '\\usepackage{icml2026}'));
    assert.match(old[0].message, /icml2026.*icml2027/);
    assert.deepStrictEqual(
      codes({ style }, doc('x', '\\usepackage{icml2027}')),
      []
    );
  });
  test('a bitmap printed too coarsely', () => {
    const at = (width: string) =>
      codes(
        { figures: { minDpi: 300 } },
        doc(
          `\\includegraphics[width=${width}]{plot}`,
          '\\usepackage{graphicx}'
        ),
        { images: [{ name: 'plot.png', bytes: png }] }
      );
    assert.deepStrictEqual(at('1cm'), []);
    assert.deepStrictEqual(at('12in'), ['warning pack/low-resolution']);
  });
});

describe('page limits', () => {
  const measured = {
    pages: 6,
    footnotes: 0,
    sections: [
      { title: '', end: 0.5 },
      { title: 'Introduction', end: 3.4 },
      { title: 'Ethics statement', end: 3.6 },
      { title: 'Conclusion', end: 4.1 },
      { title: 'Acknowledgements', end: 4.3 },
      { title: 'References', end: 5 },
      { title: 'Proofs', end: 6 },
    ],
  };
  const free = /^(ethics|acknowledge)/i;

  test('the main text is what counts, up to the references', () => {
    const near = (a: number, b: number) =>
      assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
    near(mainPages(measured, { max: 9, free }), 3.9);
    near(mainPages(measured, { max: 9 }), 4.3);
    near(mainPages({ ...measured, footnotes: 0.25 }, { max: 9 }), 4.55);
    near(mainPages({ ...measured, sections: [] }, { max: 9 }), 6);
  });

  test('over, under, and not measured', () => {
    const of = (max: number, m: typeof measured | undefined = measured) =>
      check({ pages: { max, free } }, doc('x'), { measured: m });
    assert.strictEqual(of(3)[0].severity, 'error');
    assert.match(of(3)[0].message, /3\.9 pages.*at most 3/);
    assert.strictEqual(of(4)[0].severity, 'info');
    assert.deepStrictEqual(check({ pages: { max: 3 } }, doc('x')), []);
  });

  test('an estimate in the venue’s layout is only certain when well over', () => {
    const layout = {
      columns: 1,
      columnWidth: 5.5,
      textHeight: 9,
      fontSize: 10,
      leading: 11,
      fontWidth: 1,
    } as const;
    const of = (max: number) =>
      check({ pages: { max, free, layout } }, doc('x'), { measured })[0];
    assert.strictEqual(of(3).severity, 'error');
    assert.match(of(3).message, /about 3\.9 pages/);
    assert.strictEqual(of(3.8).severity, 'warning');
    assert.strictEqual(of(4).severity, 'warning');
    assert.strictEqual(of(5).severity, 'info');
  });
});

test('a limit for the whole document is a comment at its start', () => {
  const doc = (limit: string) =>
    `\\documentclass{article}\\begin{document}\n% limit: ${limit}\n\\section{A}One two three.\\end{document}`;
  const said = (limit: string, input: Partial<PackInput> = {}) =>
    check({}, doc(limit), input)
      .filter((f) => f.code === 'pack/document-length')
      .map((f) => [f.severity, f.message]);
  const measured = { pages: 3.5, footnotes: 0.1, sections: [] };
  assert.deepStrictEqual(said('3 pages, 9 words', { measured }), [
    ['error', 'The document is 3.6 pages; it can be at most 3.'],
    ['info', 'The document is 4 words, and 9 are allowed.'],
  ]);
  assert.deepStrictEqual(said('3 pages'), []);
  assert.deepStrictEqual(said('5 characters')[0][0], 'error');
});

test('what a template left to write is pointed out', () => {
  const source =
    '\\documentclass{article}\\title{[Title]}\\begin{document}\\section{A}[Who\npaid.] See \\cite[Section 2]{a} and x[1].\\end{document}';
  const [found, ...rest] = check({}, source).filter(
    (f) => f.code === 'pack/placeholders'
  );
  assert.deepStrictEqual(rest, []);
  assert.strictEqual(found.severity, 'warning');
  assert.match(found.message, /^2 places look .*“\[Title\]”/);
  const one = check({}, source.replace('[Title]', 'T'));
  assert.match(
    one.find((f) => f.code === 'pack/placeholders')!.message,
    /^One place looks .*“\[Who paid\.\]”/
  );
});
