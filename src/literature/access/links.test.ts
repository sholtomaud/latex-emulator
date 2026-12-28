import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  libraryWorks,
  openUrl,
  parseAccess,
  proxied,
  scholarLink,
  workOf,
} from './links.ts';
import { paper } from '../test-paper.ts';

const article = {
  title: 'Light & growth',
  author: 'Lee',
  year: '2001',
  doi: '10.1000/a<b',
  isbn: '',
  journal: 'J. Light',
  volume: '3',
  issue: '2',
  page: '10',
};
const book = { ...article, doi: '', journal: '', isbn: '978-0-471-11442-0' };

describe('openUrl', () => {
  test('an article, as OpenURL 1.0, keeping what the address already has', () => {
    const url = new URL(openUrl('https://lib.edu/openurl?vid=UNI', article));
    assert.equal(url.origin + url.pathname, 'https://lib.edu/openurl');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      vid: 'UNI',
      url_ver: 'Z39.88-2004',
      ctx_ver: 'Z39.88-2004',
      rfr_id: 'info:sid/latex-emulator',
      rft_val_fmt: 'info:ofi/fmt:kev:mtx:journal',
      'rft.genre': 'article',
      'rft.atitle': 'Light & growth',
      'rft.jtitle': 'J. Light',
      'rft.volume': '3',
      'rft.issue': '2',
      'rft.spage': '10',
      'rft.aulast': 'Lee',
      'rft.date': '2001',
      rft_id: 'info:doi/10.1000/a<b',
    });
  });
  test('a book, by its ISBN', () => {
    const q = new URL(openUrl('https://lib.edu/r', book)).searchParams;
    assert.equal(q.get('rft_val_fmt'), 'info:ofi/fmt:kev:mtx:book');
    assert.equal(q.get('rft.btitle'), 'Light & growth');
    assert.equal(q.get('rft.isbn'), '9780471114420');
    assert.equal(q.has('rft_id'), false);
  });
});

describe('proxied', () => {
  test('through the proxy, however its address was given', () => {
    const target = 'https://doi.org/10.1/a?b&c';
    const plain = `https://login.p.edu/login?url=${target}`;
    assert.equal(proxied('https://login.p.edu', target), plain);
    assert.equal(proxied('https://login.p.edu/', target), plain);
    assert.equal(proxied('https://login.p.edu/login', target), plain);
    assert.equal(proxied('https://login.p.edu/login?url=', target), plain);
    assert.equal(
      proxied('https://login.p.edu/login?qurl=', target),
      `https://login.p.edu/login?qurl=${encodeURIComponent(target)}`
    );
  });
});

test('scholarLink: by DOI, else by the exact title', () => {
  assert.equal(
    scholarLink(article),
    'https://scholar.google.com/scholar?q=10.1000%2Fa%3Cb'
  );
  assert.equal(
    new URL(scholarLink({ ...book, title: 'A "B" C' })).searchParams.get('q'),
    '"A B C"'
  );
});

describe('parseAccess', () => {
  test('web addresses and an email address, or a word on what is wrong', () => {
    const none = { resolver: '', proxy: '', email: '' };
    assert.deepEqual(parseAccess(none), { ok: true, access: none });
    const good = {
      resolver: ' https://lib.edu/openurl?vid=UNI ',
      proxy: 'https://login.p.edu/login?url=',
      email: 'a@b.edu',
    };
    assert.deepEqual(parseAccess(good), {
      ok: true,
      access: { ...good, resolver: 'https://lib.edu/openurl?vid=UNI' },
    });
    for (const [field, value] of [
      ['resolver', 'javascript:alert(1)'],
      ['proxy', 'lib'],
      ['email', 'me'],
    ])
      assert.deepEqual(parseAccess({ ...none, [field]: value }), {
        ok: false,
        field,
      });
  });
});

test('libraryWorks: every entry once, with what a resolver wants', () => {
  const works = libraryWorks({
    a: `@article{lee_2001, title={{Light} \\& growth}, author={Lee, Ann and Kim, Bo}, year=2001, journal={J. Light}, volume=3, number=2, pages={10--20}, doi={https://doi.org/10.1000/x}}
@book{odum_1996, title={Accounting}, author={Odum, H. T.}, year=1996, isbn={0-471-11442-1}}`,
    b: '@misc{lee_2001, title={Duplicate}}',
  });
  assert.deepEqual(works, [
    {
      key: 'lee_2001',
      authors: 'Lee and Kim',
      title: 'Light & growth',
      author: 'Lee',
      year: '2001',
      doi: '10.1000/x',
      isbn: '',
      journal: 'J. Light',
      volume: '3',
      issue: '2',
      page: '10',
    },
    {
      key: 'odum_1996',
      authors: 'Odum',
      title: 'Accounting',
      author: 'Odum',
      year: '1996',
      doi: '',
      isbn: '0-471-11442-1',
      journal: '',
      volume: '',
      issue: '',
      page: '',
    },
  ]);
});

test('workOf: a found paper', () => {
  assert.deepEqual(
    workOf(
      paper({
        title: 'T',
        authors: [{ name: 'Ann Lee' }],
        venue: 'J',
        year: '2001',
        doi: '10.1000/x',
      })
    ),
    {
      title: 'T',
      author: 'Lee',
      year: '2001',
      doi: '10.1000/x',
      isbn: '',
      journal: 'J',
      volume: '',
      issue: '',
      page: '',
    }
  );
});
