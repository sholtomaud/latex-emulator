import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  creatorsText,
  depositCsl,
  detailsFrom,
  indexedName,
  missing,
  orcidOf,
  parseCreators,
  parseDetails,
  parseDoi,
  parseList,
  zenodoMetadata,
} from './details.ts';

const ANN = '0000-0002-1825-0097';
const BO = '0000-0002-1694-233X';
const article = String.raw`\documentclass{article}
\title{Heat \& light}
\author{Ann Lee\thanks{ORCID ${ANN}} \and Bo van der Kim}
\begin{document}
\begin{abstract}One $x<y$.

Two.\end{abstract}
Keywords: energy, light
\end{document}`;

test('orcidOf checks the last digit', () => {
  assert.equal(orcidOf(`https://orcid.org/${ANN}`), ANN);
  assert.equal(orcidOf(BO.toLowerCase()), BO);
  assert.equal(orcidOf('0000-0002-1825-0098'), '');
  assert.equal(orcidOf('none'), '');
});

test('indexedName', () => {
  for (const [given, expected] of [
    ['Howard T. Odum', 'Odum, Howard T.'],
    ['Ludwig van Beethoven', 'van Beethoven, Ludwig'],
    ['Odum,  Howard', 'Odum, Howard'],
    ['Plato', 'Plato'],
    ['', ''],
  ])
    assert.equal(indexedName(given), expected);
});

describe('detailsFrom', () => {
  test('an article', () => {
    assert.deepEqual(detailsFrom(article), {
      title: 'Heat & light',
      creators: [
        { name: 'Lee, Ann', orcid: ANN, affiliation: '' },
        { name: 'van der Kim, Bo', orcid: '', affiliation: '' },
      ],
      abstract: 'One x<y.\n\nTwo.',
      keywords: ['energy', 'light'],
      licence: 'cc-by-4.0',
      kind: 'preprint',
      communities: [],
      articleDoi: '',
    });
  });
  test('one \\author each, and an empty document', () => {
    const two = String.raw`\documentclass{elsarticle}\begin{document}\begin{frontmatter}\author[1]{Ann Lee\fnref{${ANN}}}\author{Bo Kim}\end{frontmatter}\end{document}`;
    assert.deepEqual(
      detailsFrom(two, 'accepted').creators.map((c) => c.orcid),
      [ANN, '']
    );
    assert.equal(detailsFrom(two, 'accepted').kind, 'article');
    assert.deepEqual(missing(detailsFrom('')), [
      'a title',
      'an author',
      'an abstract',
    ]);
  });
});

test('authors as text, and back', () => {
  const text = `Lee, Ann; ${ANN}; Uni; Lab\nKim, Bo`;
  const parsed = parseCreators(`${text}\n\n`);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.creators, [
    { name: 'Lee, Ann', orcid: ANN, affiliation: 'Uni; Lab' },
    { name: 'Kim, Bo', orcid: '', affiliation: '' },
  ]);
  assert.equal(creatorsText(parsed.creators), text);
  const wrong = parseCreators('Ann Lee; 0000-0002-1825-0098');
  assert.ok(!wrong.ok);
  assert.match(wrong.message, /Lee, Ann|Ann Lee/);
  // An affiliation without an ORCID keeps its place.
  const bare = creatorsText([{ name: 'A, B', orcid: '', affiliation: 'Uni' }]);
  const again = parseCreators(bare);
  assert.ok(again.ok && again.creators[0].affiliation === 'Uni');
});

test('lists and DOIs as typed', () => {
  assert.deepEqual(parseList(' a, b;a\n c '), ['a', 'b', 'c']);
  assert.equal(parseDoi(' '), '');
  assert.equal(parseDoi('https://doi.org/10.1000/x'), '10.1000/x');
  assert.equal(parseDoi('x'), null);
});

describe('what Zenodo is told', () => {
  const v = {
    version: '1.0.0',
    createdAt: Date.UTC(2026, 11, 28),
    sha256: 'ab',
  };
  test('everything given', () => {
    const d = {
      ...detailsFrom(article),
      communities: ['lab'],
      articleDoi: '10.1/a',
    };
    d.creators[0].affiliation = 'Uni';
    assert.deepEqual(zenodoMetadata(d, { ...v, label: 'submitted' }), {
      upload_type: 'publication',
      publication_type: 'preprint',
      publication_date: '2026-12-28',
      title: 'Heat & light',
      creators: [
        { name: 'Lee, Ann', affiliation: 'Uni', orcid: ANN },
        { name: 'van der Kim, Bo' },
      ],
      description: '<p>One x&lt;y.</p><p>Two.</p>',
      access_right: 'open',
      license: 'cc-by-4.0',
      prereserve_doi: true,
      version: '1.0.0 (submitted)',
      notes: 'SHA-256 of the LaTeX source: ab',
      keywords: ['energy', 'light'],
      communities: [{ identifier: 'lab' }],
      related_identifiers: [
        { identifier: '10.1/a', relation: 'isPreviousVersionOf' },
      ],
    });
  });
  test('nothing that was left empty', () => {
    const m = zenodoMetadata({ ...detailsFrom(''), title: 'T' }, v);
    assert.equal(m.version, '1.0.0');
    for (const k of ['keywords', 'communities', 'related_identifiers'])
      assert.equal(k in m, false);
  });
  test('as a reference', () => {
    const d = detailsFrom(article);
    d.creators.push({ name: 'The Lab', orcid: '', affiliation: '' });
    assert.deepEqual(depositCsl(d, v, '10.5281/z'), {
      type: 'document',
      title: 'Heat & light',
      author: [
        { family: 'Lee', given: 'Ann' },
        { family: 'van der Kim', given: 'Bo' },
        { literal: 'The Lab' },
      ],
      publisher: 'Zenodo',
      issued: { 'date-parts': [[2026, 12]] },
      DOI: '10.5281/z',
    });
  });
});

test('details from storage', () => {
  const d = detailsFrom(article);
  assert.deepEqual(parseDetails(JSON.parse(JSON.stringify(d))), d);
  assert.equal(parseDetails(null), null);
  assert.equal(parseDetails({ creators: 1 }), null);
  assert.deepEqual(
    parseDetails({ creators: [null, { name: 'A' }], keywords: [1, 'k'] }),
    {
      title: '',
      creators: [{ name: 'A', orcid: '', affiliation: '' }],
      abstract: '',
      keywords: ['k'],
      licence: 'cc-by-4.0',
      kind: 'preprint',
      communities: [],
      articleDoi: '',
    }
  );
});
