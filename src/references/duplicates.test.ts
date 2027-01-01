import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBib } from '../latex/bibtex/bib-parser.ts';
import { runBibtex } from '../latex/bibtex/bibtex.ts';
import { renderDocument } from '../render/render-document.ts';
import { buildProject } from '../workspace/project.ts';
import { mergeBib } from './bib-subset.ts';
import {
  currentKeyEdits,
  findDuplicates,
  mergeEntries,
  pairOf,
  planMerge,
} from './duplicates.ts';
import { oldKeys, withOldKeys } from './old-keys.ts';

const LEE =
  '@article{lee, author = {Ann Lee}, title = {Farms}, year = 2020, doi = {10.1/f}}';
const LEE_A =
  '@article{leea,\n  author = {Lee, Ann},\n  title = {Farms},\n  month = may,\n  journal = {J},\n  year = {2020},\n  doi = {https://doi.org/10.1/F}\n}';
const ODUM = '@book{odum, author = {H. Odum}, title = {Emergy}, year = 1996}';
const BIB = `% mine\n@string{j = {J}}\n${LEE}\n\n${ODUM}\n\n${LEE_A}\n`;

const keys = (text: string, source = '') =>
  findDuplicates(text, source).map(({ keep, drop }) => [
    keep.key,
    ...drop.map((d) => d.key),
  ]);
const apply = (
  s: string,
  edits: { start: number; end: number; text: string }[]
) =>
  edits
    .toSorted((a, b) => b.start - a.start)
    .reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), s);

describe('finding duplicates', () => {
  test('the first stays, or the key the document cites most', () => {
    assert.deepEqual(keys(BIB), [['lee', 'leea']]);
    assert.deepEqual(keys(BIB, '\\cite{leea}'), [['leea', 'lee']]);
    assert.deepEqual(keys(ODUM), []);
  });

  test('an entry BibTeX skips for its repeated key counts if it is the same work', () => {
    assert.deepEqual(keys(`${LEE}\n${LEE}`), [['lee', 'lee']]);
    assert.deepEqual(keys(`${LEE}\n@misc{lee, title = {Corals}}`), []);
  });

  test('an entry others take fields from is never dropped', () => {
    const child = '@inbook{c, title = {C}, crossref = {leea}}';
    assert.deepEqual(keys(`${child}\n${BIB}`), [['leea', 'lee']]);
    const both = `${child}\n@inbook{d, title = {D}, crossref = {lee}}\n${BIB}`;
    assert.deepEqual(keys(both), []);
  });
});

describe('merging', () => {
  const merged = mergeEntries(BIB, findDuplicates(BIB));

  test('the entry that stays gains fields and the old key; the rest is as it was', () => {
    assert.equal(
      merged,
      `% mine\n@string{j = {J}}\n${LEE.slice(0, -1)},\n  month = may,\n  journal = {J},\n  ids = {leea}\n}\n\n${ODUM}\n`
    );
    assert.deepEqual(parseBib(merged).warnings, [
      'Warning--string name "may" is undefined',
    ]);
    assert.deepEqual(findDuplicates(merged), []);
  });

  test('old keys add up, and an empty field is filled', () => {
    const more = `${merged}\n${LEE.replace('{lee,', '{leeb, ids = {leec},')}`;
    const again = mergeEntries(more, findDuplicates(more));
    assert.equal(
      parseBib(again).entries[0].fields.get('ids'),
      'leea, leeb, leec'
    );
    const empty =
      '@misc(a, title = {T}, doi = {10.1/x}, note = {})\n@misc{b, title = {T}, doi = {10.1/x}, note = {N}}';
    const [e] = parseBib(mergeEntries(empty, findDuplicates(empty))).entries;
    assert.equal(e.fields.get('note'), 'N');
    assert.equal(e.fields.get('title'), 'T');
  });

  test('a repeated key leaves no old key', () => {
    const twice = `${LEE}\n${LEE}`;
    assert.equal(
      mergeEntries(twice, findDuplicates(twice)),
      `${LEE.slice(0, -1)}\n}\n`
    );
  });

  test('a pair someone names, unless they look like two works', () => {
    const text = `${LEE}\n@misc{pre, author = {A. Lee}, title = {Farms}, year = 2019}\n${ODUM}\n@inbook{c, title = {C}, crossref = {odum}}`;
    assert.equal(typeof pairOf(text, 'LEE', 'pre'), 'object');
    assert.match(String(pairOf(text, 'lee', 'c')), /two works/);
    assert.match(String(pairOf(text, 'lee', 'nobody')), /nobody/);
    assert.match(String(pairOf(text, 'nobody', 'lee')), /nobody/);
    assert.match(String(pairOf(text, 'lee', 'Lee')), /same entry/);
    assert.match(String(pairOf(text, 'c', 'odum')), /crossref/);
  });

  test('a plan over the whole library, each file by itself', () => {
    const sources = { a: BIB, b: LEE_A };
    const plan = planMerge(sources, '');
    assert.ok(typeof plan === 'object');
    assert.deepEqual(plan.merged, [{ file: 'a', keep: 'lee', drop: ['leea'] }]);
    assert.deepEqual(Object.keys(plan.files), ['a']);
    const pair = planMerge(sources, '', { keep: 'leea', drop: 'lee' });
    assert.ok(typeof pair === 'object');
    assert.deepEqual(pair.merged, [{ file: 'a', keep: 'leea', drop: ['lee'] }]);
    assert.match(String(planMerge({ b: ODUM }, '')), /twice/);
    assert.match(
      String(planMerge(sources, '', { keep: 'lee', drop: 'x' })),
      /has both/
    );
    assert.match(
      String(planMerge(sources, '', { keep: 'lee', drop: 'odum' })),
      /two works/
    );
  });

  const SRC =
    '\\documentclass{article}\\begin{document}\\cite{leea} \\bibliographystyle{plain}\\bibliography{refs}\\end{document}';

  test('a text with the old key still resolves, in the preview and in its project', () => {
    const bst = fs.readFileSync('src/assets/bst/plain.bst', 'utf8');
    const { renderDiagnostics } = renderDocument(SRC, {
      bibFiles: { refs: merged },
      bstStyles: { plain: bst },
    });
    assert.deepEqual(
      renderDiagnostics.filter((d) => d.code === 'ref/undefined-citation'),
      []
    );
    const project = buildProject({
      name: 'P',
      source: SRC,
      bibFiles: { refs: merged },
      images: [],
    });
    const bib = new TextDecoder().decode(
      project.files.find((f) => f.path.endsWith('.bib'))!.bytes
    );
    assert.deepEqual(
      parseBib(bib).entries.map((e) => e.key),
      ['leea']
    );
    assert.match(runBibtex({ bst, bib, citations: ['leea'] }).bbl, /Farms/);
    // Opened again, its copy isn't a new entry.
    assert.deepEqual(mergeBib(merged, bib).added, []);
  });

  test('a key an entry has of its own means that entry', () => {
    const text = `${merged}\n@misc(leea, title = {Another})`;
    assert.equal(oldKeys(text).size, 0);
    assert.equal(withOldKeys(text, ['leea']), text);
    assert.equal(withOldKeys(merged, ['odum']), merged);
  });
});

describe('citing merged works by the keys they have now', () => {
  const sources = { refs: mergeEntries(BIB, findDuplicates(BIB)) };
  const now = (s: string) => apply(s, currentKeyEdits(s, sources));

  test('each citation is changed, and a work cited twice at once is cited once', () => {
    assert.equal(
      now('\\citep[p.~2]{odum, leea} \\nocite{LEEA}'),
      '\\citep[p.~2]{odum, lee} \\nocite{lee}'
    );
    assert.equal(now('\\cite{lee, odum, leea}'), '\\cite{lee,odum}');
    // The author's own repetition is left alone.
    assert.equal(now('\\cite{lee, lee}'), '\\cite{lee, lee}');
  });

  test('nothing to do without merged works, or when another file has the key', () => {
    assert.deepEqual(currentKeyEdits('\\cite{leea}', { refs: BIB }), []);
    assert.deepEqual(
      currentKeyEdits('\\cite{leea}', { ...sources, other: LEE_A }),
      []
    );
  });
});
