import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../latex/parser/parser.ts';
import {
  academicCv,
  biosketch,
  inPress,
  publications,
  shortBios,
  updatePublications,
} from './cv.ts';
import { MemoryCareer } from './papers.ts';
import { ProfileRecord } from './profile-record.ts';
import { NO_PROFILE, linesOf, parseProfile } from './profile.ts';
import type { Profile } from './profile.ts';
import { newPaper } from './submissions.ts';
import type { PaperRecord } from './submissions.ts';
import { myWorks } from './works.ts';

const BIB = String.raw`
@article{light, author = {Lee, Ann B. and M{\"u}ller, Bo}, title = {Light & growth},
  journal = {Green Letters}, year = 2024, volume = 3, number = 2, pages = {1-9}, doi = {10.1000/a}}
@inproceedings{talk, author = {Cho, C. and A. Lee and others}, title = {A talk?}, booktitle = {Proc. X}, year = 2025}
@misc{pre, author = {Ann Lee}, title = {Early}, howpublished = {arXiv}, eprint = {1}, year = 2026, url = {https://a.org/x%20y}}
@book{old, author = {Smith, Ann}, title = {Before}, publisher = {Press}, year = 2001}
@incollection{ch, author = {Lee, Ann}, title = {Chapter}, booktitle = {Book}}
@phdthesis{phd, author = {Lee, Ann}, title = {Thesis}, school = {Uni}, year = 2019}
@techreport{rep, author = {Lee, Ann}, title = {Report}, year = 2018}
@article{other, author = {Lee, Zoe}, title = {Not hers}, journal = {J}, year = 2024}
@article{nobody, title = {No author}, journal = {J}}
`;
const ME: Profile = {
  ...NO_PROFILE,
  name: 'Ann B. Lee',
  otherNames: 'Ann Smith\n',
  post: 'Senior lecturer',
  affiliation: 'Uni of X & Y',
  email: 'ann_lee@x.edu',
  orcid: '0000-0002-1825-0097',
  website: 'https://lee.org/a%20b',
  interests: 'how plants grow.',
  education: '2015–2019; PhD, Ecology; Uni\nSchool of life',
  awards: '2025; Green Prize',
};
const works = (over: Partial<Profile> = {}) =>
  myWorks({ refs: BIB, more: BIB }, { ...ME, ...over });
const accepted = (title: string): PaperRecord => ({
  ...newPaper(title, title),
  submissions: [
    {
      venue: 'Next & Co',
      steps: [{ state: 'accepted', on: '2026-01-01', version: '' }],
    },
  ],
});
const input = { profile: ME, works: works(), papers: [] };
/** No errors, as the app reads it. */
const sound = (latex: string) =>
  assert.deepEqual(
    parse(latex).diagnostics.filter((d) => d.severity === 'error'),
    []
  );

describe('the author’s works', () => {
  test('are found by name, under any of their names, newest first', () => {
    assert.deepEqual(
      works().map((w) => [w.key, w.kind, w.year]),
      [
        ['pre', 'Preprints', '2026'],
        ['talk', 'Conference papers', '2025'],
        ['light', 'Journal articles', '2024'],
        ['phd', 'Theses', '2019'],
        ['rep', 'Other work', '2018'],
        ['old', 'Books', '2001'],
        ['ch', 'Book chapters', ''],
      ]
    );
    assert.equal(
      works({ otherNames: '' }).some((w) => w.key === 'old'),
      false
    );
    assert.deepEqual(works({ name: ' ', otherNames: '' }), []);
  });

  test('a work reads as a reference, with their name in bold', () => {
    const latex = (key: string) => works().find((w) => w.key === key)!.latex;
    assert.equal(
      latex('light'),
      String.raw`\textbf{A.~B. Lee} and B.~M{\"u}ller (2024). Light \& growth. \emph{Green Letters}, 3(2), 1--9. \url{https://doi.org/10.1000/a}`
    );
    assert.equal(
      latex('talk'),
      String.raw`C.~Cho, \textbf{A.~Lee}, et al. (2025). A talk? \emph{Proc. X}.`
    );
    assert.match(latex('old'), /\(2001\)\. \\emph\{Before\}\. Press\.$/);
    assert.match(latex('pre'), /\\url\{https:\/\/a\.org\/x\\%20y\}$/);
    assert.equal(
      latex('ch'),
      String.raw`\textbf{A.~Lee}. Chapter. \emph{Book}.`
    );
  });
});

describe('a CV', () => {
  test('holds what is filled in, and nothing else', () => {
    const cv = academicCv(input);
    sound(cv);
    assert.match(cv, /Senior lecturer, Uni of X \\& Y\\\\\n/);
    assert.match(cv, /\\texttt\{ann\\_lee@x\.edu\}/);
    assert.match(cv, /\\url\{https:\/\/lee\.org\/a\\%20b\}/);
    assert.match(cv, /\\item 2015--2019: PhD, Ecology, Uni\n\\item School/);
    assert.match(cv, /interests\}\nHow plants grow\.\n/);
    assert.match(cv, /\\subsection\*\{Journal articles\}/);
    assert.doesNotMatch(cv, /Funding|Positions|In press/);
    const bare = academicCv({
      profile: { ...NO_PROFILE, name: 'A', awards: '[to come]' },
      works: [],
      papers: [],
    });
    sound(bare);
    assert.match(bare, /\[None yet\.\]/);
    assert.match(bare, /\\item \{\}\[to come\]/);
  });

  test('accepted papers are in press until the library has them', () => {
    const papers = [
      accepted('Light \\& Growth'),
      accepted('New'),
      newPaper('d', 'Draft'),
    ];
    assert.deepEqual(
      inPress({ ...input, papers }).map((p) => p.title),
      ['New']
    );
    assert.match(
      publications({ ...input, papers }),
      /\\item New\. Accepted by \\emph\{Next \\& Co\}\./
    );
  });

  test('its publications are brought up to date; the rest is left alone', () => {
    const cv = academicCv(input).replace('Senior lecturer', 'Edited by hand');
    const papers = [accepted('New')];
    const edit = updatePublications(cv, { ...input, papers })!;
    const next = cv.slice(0, edit.start) + edit.text + cv.slice(edit.end);
    sound(next);
    assert.match(next, /Edited by hand/);
    assert.match(next, /In press/);
    assert.equal(next.match(/BEGIN PUBLICATIONS/g)!.length, 1);
    const again = updatePublications(next, { ...input, papers })!;
    assert.equal(next.slice(again.start, again.end), again.text);
    assert.equal(updatePublications('no lines', input), null);
    assert.equal(updatePublications('% BEGIN PUBLICATIONS\n', input), null);
  });
});

test('a short bio says what is known', () => {
  const { line, paragraph } = shortBios(input);
  assert.equal(
    line,
    'Ann B. Lee is a senior lecturer at Uni of X & Y, working on how plants grow.'
  );
  assert.equal(
    paragraph,
    `${line} Lee’s recent work includes “Early” and “A talk?” (Proc. X). Education: PhD, Ecology, Uni. Awards include Green Prize (2025).`
  );
  const bio = (over: Partial<Profile>) =>
    shortBios({
      profile: { ...NO_PROFILE, name: 'A', ...over },
      works: [],
      papers: [],
    });
  assert.equal(bio({}).paragraph, 'A.');
  assert.equal(bio({ interests: 'x' }).line, 'A works on x.');
  assert.equal(bio({ post: 'the Dean' }).line, 'A is the Dean.');
  assert.equal(bio({ post: 'Editor' }).line, 'A is an editor.');
  assert.match(bio({ awards: 'Prize' }).paragraph, /include Prize\.$/);
});

test('biosketch text follows the common form; NIH’s adds its supplement', () => {
  const nih = biosketch('nih', input);
  const nsf = biosketch('nsf', input);
  sound(nih);
  sound(nsf);
  const parts = (latex: string) =>
    [...latex.matchAll(/\\section\*\{([^}]+)\}/g)].map((m) => m[1]);
  const common = [
    'Identifying Information',
    'Professional Preparation',
    'Appointments and Positions',
    'Products',
  ];
  assert.deepEqual(parts(nsf), common);
  assert.deepEqual(parts(nih), [
    ...common,
    'Personal Statement',
    'Honors',
    'Contributions to Science',
  ]);
  assert.match(
    nih,
    /\\section\*\{Honors\}\n% At most 15\.\n[\s\S]*Green Prize/
  );
  assert.match(nih, /% limit: 3500 characters/);
  const bare = { profile: NO_PROFILE, works: [], papers: [] };
  sound(biosketch('nih', bare));
  assert.match(biosketch('nsf', bare), /\[Your products\.\]/);
});

test('a stored profile is checked', () => {
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile([]), null);
  assert.deepEqual(parseProfile(ME), ME);
  const p = parseProfile({ name: 1, leaveOut: ['a', 1], updatedAt: 5 })!;
  assert.deepEqual([p.name, p.leaveOut, p.updatedAt], ['', ['a'], 5]);
  assert.deepEqual(linesOf(' 2020; A ;; B\n\nC; D'), [
    { when: '2020', what: 'A, B' },
    { when: '', what: 'C, D' },
  ]);
});

test('the profile is kept, one change at a time', async () => {
  const db = new MemoryCareer();
  const record = new ProfileRecord(db, () => 7);
  assert.equal(await record.saved(), null);
  await record.save({ name: 'Ann' });
  await record.save({ post: 'Editor' });
  const again = new ProfileRecord(db, () => 0);
  assert.deepEqual(await again.saved(), {
    ...NO_PROFILE,
    name: 'Ann',
    post: 'Editor',
    updatedAt: 7,
  });
});
