import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  libraryKeyOf,
  mergePapers,
  paperLink,
  plainText,
  shortNames,
} from './paper.ts';
import { paper } from './test-paper.ts';

describe('plainText', () => {
  test('drops markup and decodes entities', () => {
    assert.equal(
      plainText('<jats:p>CO<sub>2</sub> &amp; H&#x2082;O\n  rise</jats:p>'),
      'CO2 & H₂O rise'
    );
  });
  test('a comparison is not markup', () => {
    assert.equal(plainText('p < 0.05 and n > 3'), 'p < 0.05 and n > 3');
  });
  test('anything but text is empty', () => {
    assert.equal(plainText(null), '');
    assert.equal(plainText(7), '');
  });
});

describe('shortNames', () => {
  const people = (...n: string[]) => n.map((name) => ({ name }));
  test('one, two, and many', () => {
    assert.equal(shortNames([]), '');
    assert.equal(shortNames(people('Howard T. Odum')), 'Odum');
    assert.equal(
      shortNames(people('A Brown', 'B Ulgiati')),
      'Brown and Ulgiati'
    );
    assert.equal(shortNames(people('A B', 'C D', 'E F')), 'B et al.');
  });
});

describe('paperLink', () => {
  test('the DOI first, then a web address, and nothing else', () => {
    assert.equal(
      paperLink(paper({ doi: '10.1000/a<b', url: 'https://x.org/' })),
      'https://doi.org/10.1000/a%3Cb'
    );
    assert.equal(paperLink(paper({ url: 'https://x.org/' })), 'https://x.org/');
    assert.equal(paperLink(paper({ url: 'javascript:alert(1)' })), '');
    assert.equal(paperLink(paper({ url: 'nonsense' })), '');
  });
});

describe('mergePapers', () => {
  test('one work from two indexes is one paper, with the gaps filled', () => {
    const merged = mergePapers([
      [
        paper({ title: 'Light and growth', doi: '10.1000/L', citations: 3 }),
        paper({ title: 'Other' }),
      ],
      [
        paper({
          title: 'Light and Growth.',
          doi: '10.1000/l',
          abstract: 'Plants.',
          year: '2001',
          citations: 5,
          retracted: true,
          sources: ['Crossref'],
        }),
      ],
    ]);
    assert.equal(merged.length, 2);
    const [first] = merged;
    assert.equal(first.title, 'Light and growth');
    assert.equal(first.abstract, 'Plants.');
    assert.equal(first.year, '2001');
    assert.equal(first.citations, 5);
    assert.equal(first.retracted, true);
    assert.deepEqual(first.sources, ['OpenAlex', 'Crossref']);
  });
  test('a preprint and its article share a title and an author: one paper, the article’s DOI', () => {
    const a = [{ name: 'Ann Lee' }];
    const merged = mergePapers([
      [
        paper({
          title: 'Sparse attention',
          doi: '10.48550/arXiv.2101.00001',
          authors: a,
        }),
        paper({ title: 'Sparse attention', doi: '10.1000/x', authors: a }),
      ],
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].doi, '10.1000/x');
  });
  test('the same title by other people is another work', () => {
    const merged = mergePapers([
      [
        paper({
          title: 'Introduction',
          doi: '10.1000/1',
          authors: [{ name: 'A Lee' }],
        }),
        paper({
          title: 'Introduction',
          doi: '10.1000/2',
          authors: [{ name: 'B Kim' }],
        }),
      ],
    ]);
    assert.equal(merged.length, 2);
  });
  test('ranked by how high each index put it', () => {
    const p = (doi: string) => paper({ title: doi, doi });
    assert.deepEqual(
      mergePapers([
        [p('10.1000/a'), p('10.1000/b')],
        [p('10.1000/b'), p('10.1000/c')],
      ]).map((x) => x.doi),
      ['10.1000/b', '10.1000/a', '10.1000/c']
    );
  });
});

describe('libraryKeyOf', () => {
  const sources = {
    references:
      '@article{light_2001, title={Light and {G}rowth}, author={Light, A.}, year=2001, doi={10.1000/L}}\n@book{odum_1996, title={Environmental Accounting}, author={Odum, H. T.}, year=1996}',
  };
  test('by DOI, or by title and year', () => {
    assert.equal(
      libraryKeyOf(sources, paper({ doi: '10.1000/l' })),
      'light_2001'
    );
    assert.equal(
      libraryKeyOf(
        sources,
        paper({ title: 'Environmental accounting', year: '1996' })
      ),
      'odum_1996'
    );
  });
  test('not another edition, nor another work', () => {
    assert.equal(
      libraryKeyOf(
        sources,
        paper({ title: 'Environmental accounting', year: '2007' })
      ),
      ''
    );
    assert.equal(libraryKeyOf({}, paper({ doi: '10.1000/l' })), '');
  });
});
