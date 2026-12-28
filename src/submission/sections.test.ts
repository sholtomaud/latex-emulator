import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionFindings } from './sections.ts';
import type { Measured, MeasuredHeading, SectionRule } from './pack.ts';
import { applyEdits } from '../templates/switch.ts';

const doc = (body: string) =>
  `\\documentclass{article}\\begin{document}${body}\\end{document}`;
const rule = (r: Partial<SectionRule>): SectionRule => ({
  name: 'Aims',
  match: /^aims$/i,
  missing: 'error',
  why: 'Needed.',
  ...r,
});
const heading = (
  title: string,
  start: number,
  end: number,
  more: Partial<MeasuredHeading> = {}
): MeasuredHeading => ({ level: 1, title, start, end, lines: 0, ...more });
const measured = (headings: MeasuredHeading[], footnotes = 0): Measured => ({
  pages: 9,
  footnotes,
  sections: [],
  headings,
});
const check = (rules: SectionRule[], body: string, m?: Measured) =>
  sectionFindings(rules, doc(body), m);
const said = (...args: Parameters<typeof check>) =>
  check(...args).map((f) => [f.severity, f.code]);

describe('a section’s length on the page', () => {
  test('over, within, and not measured', () => {
    const aims = rule({ maxPages: 1 });
    const body = '\\section{Aims}Text.';
    const [over] = check([aims], body, measured([heading('Aims', 2, 3.2)]));
    assert.deepStrictEqual(
      [over.severity, over.code],
      ['error', 'pack/long-section']
    );
    assert.match(over.message, /“Aims” is 1\.2 pages; it can be at most 1\./);
    const [fits] = check([aims], body, measured([heading('Aims', 2, 3)]));
    assert.strictEqual(fits.severity, 'info');
    assert.match(fits.message, /1\.0 pages, and 1 is allowed/);
    assert.deepStrictEqual(said([aims], body), []);
  });

  test('a second heading of the same name is told apart', () => {
    const body =
      '\\section{Summary}\\subsection{Impact}a\\section{Project}\\subsection{Impact}b';
    const impact = rule({
      name: 'Impact',
      match: /^impact$/i,
      within: /^project$/i,
      maxPages: 1,
    });
    const m = measured([
      heading('Summary', 0, 0.5),
      heading('Impact', 0.1, 0.5, { level: 2 }),
      heading('Project', 1, 4),
      heading('Impact', 1.2, 4, { level: 2 }),
    ]);
    assert.match(check([impact], body, m)[0].message, /2\.8 pages/);
  });

  test('references after it count when the funder counts them', () => {
    const body = '\\section{Aims}Text.\\bibliography{r}';
    const m = measured([heading('Aims', 0, 7), heading('References', 7, 7.4)]);
    assert.match(
      check([rule({ maxPages: 7, references: true })], body, m)[0].message,
      /7\.4 pages/
    );
    assert.match(check([rule({ maxPages: 7 })], body, m)[0].message, /7\.0/);
  });

  test('lines are counted, and footnotes warned about', () => {
    const body = '\\section{Aims}Text.\\footnote{x}';
    const m = measured([heading('Aims', 0, 0.9, { lines: 31 })], 0.1);
    assert.deepStrictEqual(said([rule({ maxLines: 30 })], body, m), [
      ['error', 'pack/long-section'],
    ]);
    assert.deepStrictEqual(said([rule({ maxPages: 1 })], body, m), [
      ['info', 'pack/section-pages'],
      ['warning', 'pack/footnotes'],
    ]);
  });
});

describe('limits in text', () => {
  test('sentences', () => {
    const three = rule({ maxSentences: 3 });
    assert.deepStrictEqual(
      said([three], '\\section{Aims}One. Two. Three.'),
      []
    );
    assert.deepStrictEqual(
      said([three], '\\section{Aims}A. B is. C is. D is.'),
      [['error', 'pack/long-section']]
    );
  });

  test('the author’s own limit wins over the pack’s, in any section', () => {
    const body =
      '\\section{Aims}\n% limit: 3 words\nOne two three four.\n\\section{Else}\n% limit: 2 words\nOne two three.';
    const found = check([rule({ maxWords: 100 })], body);
    assert.deepStrictEqual(
      found.map((f) => f.message),
      [
        '“Aims” is 4 words; it can be at most 3.',
        '“Else” is 3 words; it can be at most 2.',
      ]
    );
  });

  test('a limit the pack leaves to the call is asked for', () => {
    const own = rule({ ownLimit: true });
    const [f] = check([own], '\\section{Aims}Text.');
    assert.deepStrictEqual([f.severity, f.code], ['info', 'pack/no-limit']);
    assert.match(f.message, /% limit: 500 words/);
    assert.deepStrictEqual(
      said([own], '\\section{Aims}\n% limit: 9 words\nText.'),
      []
    );
  });
});

test('web addresses where they aren’t allowed', () => {
  const r = rule({ noLinks: 'Reviewers can’t open them.' });
  const [f] = check([r], '\\section{Aims}See \\url{https://a.org}.');
  assert.deepStrictEqual([f.severity, f.code], ['error', 'pack/links']);
  assert.ok(f.range);
  assert.deepStrictEqual(said([r], '\\section{Aims}See https://a.org here.'), [
    ['error', 'pack/links'],
  ]);
  assert.deepStrictEqual(said([r], '\\section{Aims}Text.'), []);
});

test('a missing part of a section is added inside it', () => {
  const r = rule({ within: /^project$/i, text: '[Say.]' });
  const source = doc('\\section{Project}Text.\n\\section{Budget}Costs.');
  const [f] = sectionFindings([r], source);
  assert.match(f.message, /There is no “Aims” in “Project”/);
  assert.strictEqual(
    applyEdits(source, [f.fix!.edit]),
    doc(
      '\\section{Project}Text.\n\n\\subsection*{Aims}\n[Say.]\n\\section{Budget}Costs.'
    )
  );
  // Nothing to put it in: the missing parent is its own finding.
  assert.deepStrictEqual(said([r], '\\section{Budget}Costs.'), []);
});
