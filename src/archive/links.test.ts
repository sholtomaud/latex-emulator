import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBib } from '../latex/bibtex/bib-parser.ts';
import { archivable, citedLinks, setBibFields, waybackUrl } from './links.ts';

const COPY = 'https://web.archive.org/web/20260102030405/https://a.org/x';
const BIB = `@string{o = "Org"}
@misc{one, title = {One}, url = {https://a.org/x\\_y#part},
  archiveurl = {${COPY}}, archivedate = {2026-01-02}}
@misc{two,
  title = {Two},
  url = "http://b.org/",
}
@article{three, title = {Three}, url = {https://doi.org/10.1/x}}
@misc{unused, title = {Unused}, url = {https://unused.org/}}
`;
const doc = (body: string) =>
  `\\documentclass{article}\\begin{document}${body}\\bibliography{refs,none}\\end{document}`;

test('links come from the text and from the works cited, once each', () => {
  const links = citedLinks(
    doc(
      String.raw`\cite{One,two,three} \url{http://b.org} \href{https://c.org/a\%20b}{C} \url{https://c.org/a\%20b}`
    ),
    { refs: BIB, other: '@misc{two, url={https://other.org}}' }
  );
  assert.deepEqual(
    links.map((l) => [l.url, l.inText, l.entries.map((e) => e.key)]),
    [
      ['http://b.org/', true, ['two']],
      ['https://c.org/a%20b', true, []],
      ['https://a.org/x_y', false, ['one']],
    ]
  );
  assert.deepEqual(links[2].entries[0], {
    file: 'refs',
    key: 'one',
    archiveUrl: COPY,
    archiveDate: '2026-01-02',
  });
});

test('\\nocite{*} cites everything', () => {
  assert.equal(
    citedLinks(doc(String.raw`\nocite{*}`), { refs: BIB }).length,
    3
  );
});

test('what can’t or needn’t be archived is left out', () => {
  for (const url of [
    '',
    'not a link',
    'mailto:a@b.org',
    'javascript:alert(1)',
    'https://dx.doi.org/10.1/x',
    'https://archive.org/details/x',
    COPY,
    'http://localhost:8080/',
    'http://intranet/',
    'https://nas.local/',
    'http://10.0.0.1/',
    'http://[::1]/',
    'https://me:secret@a.org/',
  ])
    assert.equal(archivable(url), '', url);
  assert.equal(archivable(' https://a.org/x#y '), 'https://a.org/x');
});

test('only a Wayback Machine address is taken as a copy', () => {
  assert.equal(waybackUrl(COPY.replace('https:', 'http:')), COPY);
  assert.equal(waybackUrl('https://evil.org/web/20260102/https://a.org'), '');
  assert.equal(waybackUrl('javascript:alert(1)'), '');
});

test('fields are added to an entry, the rest byte for byte', () => {
  const fields = { archiveurl: COPY, archivedate: '2026-03-04' };
  const two = setBibFields(BIB, 'two', fields);
  assert.equal(
    two,
    BIB.replace(
      'url = "http://b.org/",\n}',
      `url = "http://b.org/",\n  archiveurl = {${COPY}},\n  archivedate = {2026-03-04}\n}`
    )
  );
  // Set again: replaced, not repeated.
  const again = setBibFields(two, 'two', { ...fields, archivedate: '2027' });
  assert.equal(again, two.replace('2026-03-04', '2027'));
  const [one] = parseBib(setBibFields(BIB, 'one', fields)).entries;
  assert.equal(one.fields.get('archivedate'), '2026-03-04');
  assert.equal(one.fields.get('url'), 'https://a.org/x\\_y#part');
  assert.equal(setBibFields(BIB, 'nobody', fields), BIB);
});

test('an entry in parentheses, or with a macro, is changed too', () => {
  const text = '@misc(k, title = "T", archivedate = jan # "x")';
  const out = setBibFields(text, 'k', { archivedate: '2026', note: 'n' });
  const [e] = parseBib(out).entries;
  assert.equal(e.fields.get('note'), 'n');
  assert.equal(e.fields.get('archivedate'), '2026');
});
