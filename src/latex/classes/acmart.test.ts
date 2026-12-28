import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toLatex } from '../ast/to-latex.ts';
import { parse } from '../parser/parser.ts';
import {
  acmFront,
  acmIssue,
  acmOptions,
  andify,
  authorGroups,
  copyrightOwner,
  permission,
} from './acmart.ts';
import { risen } from './article.ts';
import { classLayout } from './layout.ts';

const layout = (...options: string[]) =>
  classLayout({ name: 'acmart', options });
const front = (source: string) => acmFront(parse(source).root.children);

describe('acmart.cls as data', () => {
  test('the three pages, in the class’s own sizes', () => {
    const sizes = (...o: string[]) => {
      const { geometry: g, css } = layout(...o);
      return [css, g.textWidth, g.columnSep, g.sizes.normalsize.fontSize];
    };
    assert.deepStrictEqual(sizes(), [
      'acm journal manuscript',
      430.00462,
      undefined,
      9,
    ]);
    assert.deepStrictEqual(sizes('acmsmall').slice(0, 2), [
      'acm journal',
      395.8225,
    ]);
    assert.deepStrictEqual(sizes('sigconf').slice(0, 3), [
      'acm conference',
      506.295,
      24,
    ]);
    assert.strictEqual(sizes('sigconf', '10pt')[3], 10);
  });
  test('a manuscript’s lines are one and a half apart', () => {
    const { normalsize } = layout('manuscript').geometry.sizes;
    assert.ok(normalsize.baselineskip > 13, `${normalsize.baselineskip}`);
  });
  test('options: key=value, retired formats, and what isn’t laid out', () => {
    const o = acmOptions(['format=sigconf', 'anonymous', 'review=false']);
    assert.strictEqual(o.format, 'sigconf');
    assert.deepStrictEqual([...o.flags], ['anonymous']);
    assert.deepStrictEqual(o.other, []);
    assert.deepStrictEqual(acmOptions(['acmtog', 'review']).other, [
      'acmtog',
      'review',
    ]);
    assert.deepStrictEqual(layout('acmlarge').otherOptions, ['acmlarge']);
  });
  test('captions, lists and theorems', () => {
    assert.strictEqual(layout('sigconf').captions.end, ': ');
    assert.strictEqual(layout('acmsmall').captions.figure, 'Fig.\u00a0');
    const { enumerateLabel, theorems } = layout();
    assert.deepStrictEqual(
      [1, 2, 3, 4].map((d) => enumerateLabel!(d, 2)),
      ['(2)', '(b)', '(ii)', '(B)']
    );
    assert.strictEqual(enumerateLabel!(3, 12), '(12)');
    assert.strictEqual(theorems!.lemma.counter, 'theorem');
  });
});

test('risen: how far Chromium lifts a baseline off TeX’s', () => {
  // Measured in the pinned browser: pixels from the top of the line.
  for (const [size, skip, drawn] of [
    [10, 12, 11],
    [9, 11, 10],
    [9, 13.75, 12],
    [8, 12.5, 10],
    [10.95, 13, 13],
  ]) {
    const px = 96 / 72.27;
    const ideal = ((skip - size) / 2 + 0.806 * size) * px;
    assert.ok(Math.abs(risen(size, skip) * px - (ideal - drawn)) < 1e-9);
  }
});

describe('acmart’s title page', () => {
  test('titles, authors, their notes and where they are', () => {
    const f = front(String.raw`\title[Short]{Long\titlenote{Paid by X.}}
\subtitle{More\subtitlenote{And Y.}}
\titlenote{Z.}
\author[A.]{Ada}\authornote{Equal.}\email{a@x.org}
\author{Bo}\authornotemark[1]
\affiliation{\department{D}\institution{U}\city{C}\state{S}\country{K}\postcode{1}}
\authorsaddresses{Here.}
\thanks{T.}
\renewcommand{\shortauthors}{Ada and Bo}
\renewcommand{\other}{x}`);
    assert.strictEqual(toLatex(f.title), 'Long');
    assert.strictEqual(toLatex(f.shortTitle), 'Short');
    assert.strictEqual(toLatex(f.subtitle!), 'More');
    assert.deepStrictEqual(f.titleNotes.map(toLatex), [
      'Paid by X.',
      'And Y.',
      'Z.',
    ]);
    const [ada, bo] = f.authors;
    assert.strictEqual(toLatex(ada.short!), 'A.');
    assert.strictEqual(toLatex(ada.notes[0] as never), 'Equal.');
    assert.deepStrictEqual(bo.notes, [1]);
    const at = bo.after[0];
    assert.ok(at.kind === 'affiliation');
    assert.strictEqual(toLatex(at.of.state), 'S');
    assert.strictEqual(authorGroups(f.authors).length, 1);
    assert.strictEqual(toLatex(f.shortAuthors!), 'Ada and Bo');
    assert.strictEqual(toLatex(f.addresses!), 'Here.');
    assert.strictEqual(f.thanks.length, 1);
    // Nothing to hang them on, and an empty subtitle.
    const none = front(
      '\\email{a}\\affiliation{}\\authornote{b}\\authornotemark\\subtitle{ }'
    );
    assert.deepStrictEqual(none.authors, []);
    assert.strictEqual(none.subtitle, null);
  });
  test('concepts, dates and \\settopmatter', () => {
    const f = front(String.raw`\ccsdesc[500]{G~A}\ccsdesc{G~B}\ccsdesc{H}
\received{1 May}\received{2 May}\received[accepted]{3 May}
\settopmatter{printccs=false, printfolios}\keywords{a, b}
\begin{document}\begin{abstract}A.\end{abstract}
\begin{teaserfigure}F\end{teaserfigure}\begin{center}C\end{center}\end{document}`);
    assert.deepStrictEqual(f.concepts, [
      {
        general: 'G',
        specific: [
          { name: 'A', weight: 500 },
          { name: 'B', weight: 100 },
        ],
      },
      { general: 'H', specific: [] },
    ]);
    assert.deepStrictEqual(
      f.received.map((r) => r.what),
      ['Received', 'revised', 'accepted']
    );
    assert.deepStrictEqual(f.topmatter, {
      printccs: 'false',
      printfolios: 'true',
    });
    assert.strictEqual(toLatex(f.abstract!), 'A.');
    assert.strictEqual(f.teasers.length, 1);
  });
  test('names joined as amsart does', () => {
    const say = (n: number) =>
      Array.from('ABC'.slice(0, n))
        .map((x, i) => andify(i, n) + x)
        .join('');
    assert.deepStrictEqual([1, 2, 3].map(say), ['A', 'A and B', 'A, B, and C']);
  });
  test('where a paper appears, given or the class’s own', () => {
    const today = new Date(2026, 11, 28);
    const given = acmIssue(
      front(
        '\\acmJournal{TOCHI}\\acmYear{2025}\\acmMonth{8}\\acmDOI{10.1145/1_2}\\setcopyright{cc}\\acmConference{C}{D}{E}'
      ),
      'acmsmall',
      today
    );
    assert.deepStrictEqual(
      [given.journal, given.issn, given.date, given.doi, given.copyright],
      [
        'ACM Trans. Comput.-Hum. Interact.',
        '1073-0516',
        'August 2025',
        '10.1145/1_2',
        'cc',
      ]
    );
    assert.strictEqual(given.booktitle, 'Proceedings of C');
    const none = acmIssue(front(''), 'sigconf', today);
    assert.strictEqual(none.date, 'December 2026');
    assert.match(none.booktitle, /^Proceedings of ACM Conference \(/);
    assert.strictEqual(acmIssue(front(''), 'acmsmall', today).booktitle, '');
  });
  test('whose the copyright is, and what may be done', () => {
    assert.match(permission('acmcopyright'), /others than ACM must/);
    assert.match(permission('acmlicensed'), /others than the author\(s\)/);
    assert.match(permission('rightsretained'), /third-party/);
    assert.match(permission('cc'), /Creative Commons/);
    assert.strictEqual(permission('none'), '');
    assert.deepStrictEqual(
      ['none', 'usgov', 'acmcopyright', 'cagov'].map(copyrightOwner),
      ['', '', 'ACM.', 'Copyright Crown in Right of Canada.']
    );
    assert.match(copyrightOwner('acmlicensed'), /licensed to ACM\.$/);
    assert.match(copyrightOwner('rightsretained'), /owner\/author\(s\)\.$/);
  });
});
