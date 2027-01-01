import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CiteChecker,
  citeKeyRanges,
  renameCiteKey,
  searchTextFor,
} from './cite-check.ts';
import type { ZoteroSearch } from './zotero.ts';

const LIBRARY = `@article{giannantoni_maximum_2002,
  author = {Giannantoni, Corrado}, title = {The Maximum Em-Power Principle}, year = {2002}}
@book{odum_environmental_1996,
  author = {Odum, Howard T.}, title = {Environmental Accounting}, year = {1996}}`;

const csl = (
  family: string,
  title: string,
  year: number,
  more: Record<string, unknown> = {}
) => ({
  type: 'article-journal',
  title,
  author: [{ family, given: 'C.' }],
  issued: { 'date-parts': [[year]] },
  ...more,
});
const hit = (c: ReturnType<typeof csl>) => ({
  title: c.title,
  creators: c.author[0].family,
  year: String(c.issued['date-parts'][0][0]),
  csl: c,
});

function make(answer: ZoteroSearch | null) {
  const queries: string[] = [];
  const added: string[] = [];
  let sources = { references: LIBRARY };
  const checker = new CiteChecker({
    sources: () => sources,
    search: async (q) => {
      queries.push(q);
      return answer;
    },
    add: async (s) => {
      added.push(s.key);
      sources = { references: `${sources.references}\n${s.text}` };
    },
  });
  return { checker, queries, added };
}
const found = (...c: ReturnType<typeof csl>[]): ZoteroSearch => ({
  ok: true,
  hits: c.map(hit),
});

describe('citation keys in a piece of LaTeX', () => {
  test('every key of every citation command, with its range', () => {
    const text = 'A \\citep[see][p.~2]{a_1, b_2} and \\emph{\\cite{a_1}} b_2';
    const keys = citeKeyRanges(text);
    assert.deepEqual(
      keys.map((k) => k.key),
      ['a_1', 'b_2', 'a_1']
    );
    for (const k of keys) assert.equal(text.slice(k.start, k.end), k.key);
  });

  test('not in verbatim or comments; \\nocite{*} is no key; an open brace is tolerated', () => {
    assert.deepEqual(
      citeKeyRanges(
        '\\begin{verbatim}\\cite{x}\\end{verbatim}% \\cite{y}\n\\nocite{*}'
      ),
      []
    );
    assert.deepEqual(
      citeKeyRanges('\\cite{abc').map((k) => k.key),
      ['abc']
    );
  });

  test('renaming a key changes only that key, in citations', () => {
    assert.equal(
      renameCiteKey('old \\cite{old,older} \\citet{old}', 'old', 'new'),
      'old \\cite{new,older} \\citet{new}'
    );
  });
});

test('what to search for: the author and the year of a key, whatever its form', () => {
  assert.equal(searchTextFor('giannantoni_Emergy_2006'), 'giannantoni 2006');
  assert.equal(searchTextFor('Smith2020'), 'Smith 2020');
  assert.equal(searchTextFor('odum1996environmental'), 'odum 1996');
  assert.equal(searchTextFor('vanDerWaals:1873a'), 'vanDerWaals 1873');
  assert.equal(searchTextFor('knuth'), 'knuth');
  assert.equal(searchTextFor('12'), '');
});

describe('CiteChecker', () => {
  test('a key in the library is found without asking Zotero, whatever its case', async () => {
    const { checker, queries } = make(found());
    assert.equal(
      (await checker.check('Odum_Environmental_1996')).state,
      'library'
    );
    assert.deepEqual(queries, []);
  });

  test('before the lookup a missing key is "unchecked"; afterwards the answer is kept', async () => {
    const { checker, queries } = make(found());
    assert.equal(checker.view('nobody_x_1999').state, 'unchecked');
    let changes = 0;
    checker.addEventListener('change', () => changes++);
    const pending = checker.check('nobody_x_1999');
    assert.equal(checker.view('nobody_x_1999').state, 'checking');
    assert.equal((await pending).state, 'missing');
    await checker.check('nobody_x_1999');
    assert.deepEqual(queries, ['nobody 1999']);
    assert.equal(changes, 2);
    checker.reset();
    assert.equal(checker.view('nobody_x_1999').state, 'unchecked');
  });

  test('a key Zotero has: by our form of key, or by its own citation key', async () => {
    const ours = make(
      found(csl('Giannantoni', 'Emergy analysis as an ordinal theory', 2006))
    );
    const a = await ours.checker.check('giannantoni_Emergy_2006');
    assert.equal(a.state, 'zotero');
    // It is added under the key that was cited.
    assert.match(a.item!.text, /^@article\{giannantoni_Emergy_2006,/);

    const own = make(
      found(csl('Smith', 'A title', 2020, { 'citation-key': 'smithTitle2020' }))
    );
    assert.equal((await own.checker.check('smithTitle2020')).state, 'zotero');
  });

  test('a work of Zotero’s that the library has under another key is that one', async () => {
    const { checker, added } = make(
      found(
        csl('Giannantoni', 'The maximum em-power principle', 2002, {
          'citation-key': 'giannantoni2002',
        })
      )
    );
    const c = await checker.check('giannantoni2002');
    assert.equal(c.state, 'missing');
    assert.equal(c.known, 'giannantoni_maximum_2002');
    assert.deepEqual(
      c.candidates.map((x) => [x.key, x.from]),
      [['giannantoni_maximum_2002', 'library']]
    );
    assert.deepEqual(await checker.ensure('\\cite{giannantoni2002}'), [
      'giannantoni2002',
    ]);
    assert.equal(added.length, 0);
  });

  test('a key found nowhere: the closest references, from the library first', async () => {
    const { checker } = make(
      found(
        csl('Giannantoni', 'Mathematics for generative processes', 2006),
        csl('Rossi', 'Unrelated', 2006)
      )
    );
    const c = await checker.check('giannantoni_maximum_2006');
    assert.equal(c.state, 'missing');
    assert.deepEqual(
      c.candidates.map((x) => [x.key, x.from]),
      [
        ['giannantoni_maximum_2002', 'library'],
        ['giannantoni_mathematics_2006', 'zotero'],
      ]
    );
  });

  test('the same author alone is not close: another year and topic', async () => {
    const { checker } = make(found());
    const c = await checker.check('giannantoni_ordinal_2010');
    assert.deepEqual(c.candidates, []);
  });

  test('no route to Zotero, or a failed search, is not "missing" and is asked again', async () => {
    const off = make(null);
    const c = await off.checker.check('nobody_x_1999');
    assert.equal(c.state, 'no-zotero');
    await off.checker.check('nobody_x_1999');
    assert.equal(off.queries.length, 2);
    const failed = make({ ok: false, message: 'Zotero didn’t answer.' });
    const f = await failed.checker.check('nobody_x_1999');
    assert.equal(f.state, 'failed');
    assert.equal(f.message, 'Zotero didn’t answer.');
  });

  test('a search that throws, or a record that can’t be converted, is handled', async () => {
    const checker = new CiteChecker({
      sources: () => ({}),
      search: async () => {
        throw new Error('boom');
      },
      add: async () => {},
    });
    assert.equal((await checker.check('abel_b_1999')).state, 'failed');
    const bad = make({
      ok: true,
      hits: [{ title: 'T', creators: '', year: '', csl: null }],
    });
    assert.equal((await bad.checker.check('abel_b_1999')).state, 'missing');
  });

  test('ensure adds what Zotero has, and names what is still missing', async () => {
    const { checker, added } = make(
      found(csl('Giannantoni', 'Emergy analysis', 2006))
    );
    const r = await checker.ensure(
      '\\cite{giannantoni_emergy_2006,odum_environmental_1996} \\cite{made_up_1900}'
    );
    assert.deepEqual(added, ['giannantoni_emergy_2006']);
    assert.deepEqual(r, ['made_up_1900']);
    assert.equal(checker.view('giannantoni_emergy_2006').state, 'library');
  });

  test('adopting a Zotero candidate adds it; a library one needs nothing', async () => {
    const { checker, added } = make(
      found(csl('Giannantoni', 'Mathematics for processes', 2006))
    );
    const c = await checker.check('giannantoni_maximum_2006');
    for (const x of c.candidates) await checker.adopt(x);
    assert.deepEqual(added, ['giannantoni_mathematics_2006']);
  });

  test('searching the library by author, title or year', () => {
    const { checker } = make(null);
    assert.deepEqual(
      checker.search('odum').map((e) => e.key),
      ['odum_environmental_1996']
    );
    // Several words must all match.
    assert.deepEqual(
      checker.search('Giannantoni 2002').map((e) => e.key),
      ['giannantoni_maximum_2002']
    );
    assert.deepEqual(checker.search('Giannantoni 1996'), []);
  });

  test('repairs for undefined citations in a range of the document', async () => {
    const { checker } = make(
      found(csl('Giannantoni', 'Mathematics for processes', 2006))
    );
    const text =
      'x \\cite{odum_environmental_1996} \\cite{giannantoni_maximum_2006} y';
    const at = text.indexOf('giannantoni');
    const repairs = await checker.repairs(text, at, at, true);
    assert.deepEqual(
      repairs.map((r) => r.title),
      [
        'Cite giannantoni_maximum_2002 instead (Giannantoni 2002)',
        'Cite giannantoni_mathematics_2006 instead, from Zotero (Giannantoni 2006)',
      ]
    );
    assert.equal(
      text.slice(repairs[0].edit!.start, repairs[0].edit!.end),
      'giannantoni_maximum_2006'
    );
    assert.equal(repairs[1].add?.key, 'giannantoni_mathematics_2006');
    assert.deepEqual(await checker.repairs(text, 0, 5, true), []);
  });

  test('a repair for a key Zotero has only adds it; without lookup Zotero isn’t asked', async () => {
    const { checker, queries } = make(
      found(csl('Giannantoni', 'Emergy analysis', 2006))
    );
    const text = '\\cite{giannantoni_emergy_2006}';
    assert.deepEqual(await checker.repairs(text, 8, 8, false), []);
    assert.deepEqual(queries, []);
    const [r] = await checker.repairs(text, 8, 8, true);
    assert.equal(r.title, 'Add giannantoni_emergy_2006 from Zotero');
    assert.equal(r.edit, undefined);
  });
});
