import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBib } from '../latex/bibtex/bib-parser.ts';
import {
  entryWork,
  findInput,
  maybeSameWork,
  sameWork,
  workOf,
} from './same-work.ts';

const work = (bib: string) => workOf(parseBib(bib).entries[0]);
const same = (a: string, b: string) => sameWork(work(a), work(b));
const maybe = (a: string, b: string) => maybeSameWork(work(a), work(b));

const BROWN = `@article{brown_energy_2004,
  author = {Brown, Mark T. and Ulgiati, Sergio},
  title = {Energy quality, emergy, and transformity},
  journal = {Ecological Modelling}, volume = {178}, pages = {201--213},
  year = 2004, doi = {10.1016/S0304\\_3800}
}`;

describe('the same work', () => {
  test('by DOI, however it is written', () => {
    for (const doi of [
      'doi = {https://doi.org/10.1016/s0304_3800}',
      'doi = {DOI: 10.1016/S0304_3800}',
      'url = {https://dx.doi.org/10.1016/S0304\\_3800}',
    ])
      assert.ok(
        same(
          BROWN,
          `@misc{x, title = {Energy Quality, Emergy, and Transformity: a study}, ${doi}}`
        ),
        doi
      );
    assert.ok(!same(BROWN, BROWN.replace('S0304', 'S0999')));
  });

  test('a chapter with its book’s DOI is not the book', () => {
    assert.ok(
      !same(
        '@book{b, title = {Systems ecology}, doi = {10.1/b}}',
        '@incollection{c, title = {Coral reefs at night}, doi = {10.1/b}}'
      )
    );
  });

  test('an arXiv paper, by its number in any field', () => {
    const a =
      '@misc{a, title = {T}, eprint = {2101.00001}, archiveprefix = {arXiv}}';
    for (const b of [
      'url = {https://arxiv.org/abs/2101.00001v2}',
      'doi = {10.48550/arXiv.2101.00001}',
    ])
      assert.ok(same(a, `@article{b, title = {T}, ${b}}`), b);
  });

  test('without a DOI on both: title, authors, year and kind', () => {
    const noDoi = `@article{x, author = {M. T. Brown and S. Ulgiati}, title = {{Energy} Quality, Emergy, and Transformity}, year = {2004}}`;
    assert.ok(same(BROWN, noDoi));
    assert.ok(same(BROWN, noDoi.replace('S. Ulgiati', 'others')));
    const subtitled = noDoi.replace('Transformity', 'Transformity: a review');
    assert.ok(same(BROWN, subtitled));
    assert.ok(!same(subtitled, subtitled.replace('a review', 'a reply')));
    for (const [from, to] of [
      ['S. Ulgiati', 'S. Ulgiati and A. Third'],
      ['M. T. Brown', 'K. Green'],
      ['2004', '2005'],
      ['@article', '@inproceedings'],
      ['Emergy,', 'Exergy,'],
      ['year', 'volume = 9, year'],
      ['year', 'pages = {1--2}, year'],
    ])
      assert.ok(!same(BROWN, noDoi.replace(from, to)), to);
    assert.ok(
      !same(
        '@book{a, title = {T}, author = {A B}, edition = {1}}',
        '@book{b, title = {T}, author = {A B}, edition = {2}}'
      )
    );
  });

  test('unsigned notices need the same journal too', () => {
    const a =
      '@article{a, title = {Editorial}, journal = {Nature}, year = 2020}';
    assert.ok(same(a, a));
    assert.ok(!same(a, a.replace('Nature', 'Science')));
  });

  test('a web page, by its address while either has no title', () => {
    const page = '@misc{a, url = {https://www.example.org/eroi/}}';
    assert.ok(
      same(page, '@misc{b, title = {EROI}, url = {http://example.org/eroi}}')
    );
    assert.ok(!same(page, '@misc{b, url = {https://example.org/other}}'));
    assert.ok(!same('@misc{a,}', '@misc{b,}'));
    assert.ok(!same('@misc{a, title={?}}', '@misc{b, title={!}}'));
  });

  test('perhaps: a preprint and its article, or another year', () => {
    const preprint = BROWN.replace(
      '10.1016/S0304\\_3800',
      '10.48550/arXiv.2101.00001'
    );
    assert.ok(!same(BROWN, preprint));
    assert.ok(maybe(BROWN, preprint));
    assert.ok(maybe(BROWN, BROWN));
    assert.ok(!maybe(BROWN, preprint.replace('Brown', 'Green')));
    assert.ok(!maybe(BROWN, '@misc{x, author = {Brown, M}, title = {Corals}}'));
    assert.ok(!maybe('@misc{a,}', '@misc{b,}'));
  });
});

describe('finding a work in the library', () => {
  const sources = { a: '@misc{k, title = {Other}}', b: BROWN, c: BROWN };
  test('by its entry, in the wanted file first', () => {
    const again = BROWN.replace('brown_energy_2004', 'mine');
    assert.deepEqual(entryWork(sources, again), {
      file: 'b',
      key: 'brown_energy_2004',
    });
    assert.equal(entryWork(sources, again, 'c')?.file, 'c');
    assert.equal(entryWork(sources, '@misc{n, title = {New}}'), null);
    assert.equal(entryWork(sources, 'not BibTeX'), null);
  });

  test('by what is typed into Add reference', () => {
    assert.equal(findInput(sources, 'doi:10.1016/s0304_3800')?.file, 'b');
    assert.equal(findInput(sources, '10.1016/else'), null);
    assert.equal(findInput(sources, 'https://example.org'), null);
    assert.equal(findInput(sources, 'words'), null);
  });
});
