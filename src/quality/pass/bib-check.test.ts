import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDois, duplicates, withDoi } from './bib-check.ts';
import { sameTitle } from '../../references/same-work.ts';
import { replaceText } from '../../changes/changes.ts';

const entry = (key: string, title: string, over = '') =>
  `@article{${key}, title={${title}}, author={Lee, Ann}, year=2001${over}}\n`;
const doc = (body: string) => `\\begin{document}\n${body}\n\\end{document}`;
const FARMS = 'Growth of dryland farms';

/** doi.org and Crossref, by the end of the URL's path. */
function services(
  works: Record<string, string | number>,
  hits: { DOI: string; title: string; year?: number }[] | number = []
) {
  const sent: string[] = [];
  const fetch = async (url: string) => {
    sent.push(decodeURIComponent(url));
    if (url.startsWith('https://api.crossref.org/'))
      return typeof hits === 'number'
        ? new Response('', { status: hits })
        : Response.json({
            message: {
              items: hits.map((h) => ({
                DOI: h.DOI,
                title: [h.title],
                issued: { 'date-parts': [[h.year ?? 2001]] },
              })),
            },
          });
    const work = works[decodeURIComponent(url.split('doi.org/')[1])] ?? 404;
    if (work === 0) throw new Error('offline');
    return typeof work === 'number'
      ? new Response('', { status: work })
      : Response.json({ type: 'article-journal', title: work });
  };
  return { sent, fetch };
}
const check = (
  body: string,
  bib: string,
  fetch: (url: string) => Promise<Response>,
  signal = new AbortController().signal
) => checkDois(doc(body), { mine: bib }, { fetch, signal });

describe('titles', () => {
  test('one work, written two ways', () => {
    assert.ok(sameTitle(FARMS, 'Growth of Dryland Farms: a review'));
    assert.ok(
      sameTitle(
        'Growth of dry-land farms in the Sahel region',
        'Growth of farms in the Sahel region'
      )
    );
    assert.ok(sameTitle('', 'Anything'));
    assert.ok(!sameTitle(FARMS, 'Deep sea corals'));
    assert.ok(!sameTitle('Farms', 'Farms and their many other enemies'));
  });
});

describe('DOIs', () => {
  const bib = entry('lee', FARMS, ', doi={10.1000/lee}');

  test('a DOI that leads to its work is fine, and only DOIs were sent', async () => {
    const s = services({ '10.1000/lee': FARMS });
    const r = await check(
      'As \\cite{lee}, \\cite{lee}, \\cite{gone}.',
      bib,
      s.fetch
    );
    assert.deepEqual(r, { works: 1, findings: [], unchecked: 0 });
    assert.deepEqual(s.sent, ['https://doi.org/10.1000/lee']);
  });

  test('a dead DOI gets the one Crossref has for the same title', async () => {
    const s = services({}, [
      { DOI: '10.1000/right', title: FARMS },
      { DOI: '10.1000/old', title: FARMS, year: 1980 },
      { DOI: '10.1000/other', title: 'Corals' },
    ]);
    const r = await check('As \\cite{lee}.', bib, s.fetch);
    assert.equal(
      r.findings[0].message,
      'The DOI of lee (10.1000/lee) doesn’t exist. Crossref has 10.1000/right for this title.'
    );
    assert.deepEqual(r.findings[0].fix, {
      key: 'lee',
      from: '10.1000/lee',
      to: '10.1000/right',
    });
  });

  test('another work’s DOI is named; two candidates are none', async () => {
    const s = services({ '10.1000/lee': 'Deep sea <i>Corals</i>' }, [
      { DOI: '10.1000/a', title: FARMS },
      { DOI: '10.1000/b', title: FARMS },
    ]);
    const r = await check('As \\cite{lee}.', bib, s.fetch);
    assert.equal(
      r.findings[0].message,
      'The DOI of lee (10.1000/lee) is another work’s: “Deep sea Corals”. Look it up and correct it in References.'
    );
    assert.equal(r.findings[0].fix, undefined);
  });

  test('no answer is not a wrong DOI', async () => {
    for (const status of [503, 0]) {
      const s = services({ '10.1000/lee': status });
      const r = await check('As \\cite{lee}.', bib, s.fetch);
      assert.deepEqual(r, { works: 1, findings: [], unchecked: 1 });
    }
    // Crossref not answering leaves the finding, without a fix.
    const s = services({}, 500);
    const r = await check('As \\cite{lee}.', bib, s.fetch);
    assert.equal(r.findings[0].fix, undefined);
  });

  test('works without a DOI aren’t looked up; Stop stops', async () => {
    const s = services({});
    const r = await check('As \\cite{kim}.', entry('kim', 'Corals'), s.fetch);
    assert.deepEqual([r.works, s.sent], [1, []]);
    const stopped = await check(
      'As \\cite{lee}.',
      bib,
      s.fetch,
      AbortSignal.abort()
    );
    assert.equal(stopped.works, 0);
  });

  test('the correction is made in the entry, wherever it has the DOI', () => {
    const other = entry('kim', 'Corals', ', doi={10.1000/lee}');
    const url = ', doi={10.1000/LEE}, url={https://doi.org/10.1000/lee}';
    const sources = { a: other, b: entry('lee', FARMS, url) };
    const fix = { key: 'lee', from: '10.1000/lee', to: '10.1000/$&' };
    const next = withDoi(sources, fix)!;
    assert.equal(next.file, 'b');
    assert.match(
      next.text,
      /doi=\{10\.1000\/\$&\}, url=\{https:\/\/doi\.org\/10\.1000\/\$&\}/
    );
    assert.equal(withDoi(sources, { ...fix, from: '10.1000/x' }), null);
    assert.equal(withDoi(sources, { ...fix, key: 'nobody' }), null);
  });
});

describe('duplicates', () => {
  const merged = (body: string, bib: string) => {
    let source = doc(body);
    for (const d of duplicates(source, { mine: bib }))
      source = replaceText(source, d.edits);
    return source;
  };

  test('one work under two keys keeps the key cited most', () => {
    const bib =
      entry('a', FARMS, ', doi={10.1000/lee}') +
      entry('b', 'Growth of farms', ', doi={10.1000/LEE}');
    assert.equal(
      merged('\\cite{a} and \\cite{b, c}, \\cite{b}.', bib),
      doc('\\cite{b} and \\cite{b, c}, \\cite{b}.')
    );
  });

  test('cited together, the extra key goes with its comma', () => {
    const bib = entry('a', FARMS) + entry('b', FARMS);
    assert.equal(
      merged('\\cite{a}, \\cite{a, b}, \\cite{b, a, c}.', bib),
      doc('\\cite{a}, \\cite{a}, \\cite{a, c}.')
    );
  });

  test('different works, and works it can’t tell apart, are left alone', () => {
    const bib =
      entry('a', FARMS, ', doi={10.1000/1}') +
      entry('b', FARMS, ', doi={10.1000/2}') +
      entry('c', '') +
      entry('d', '') +
      entry('e', 'Corals');
    assert.deepEqual(
      duplicates(doc('\\cite{a,b,c,d,e,E,nobody}.'), { mine: bib }),
      []
    );
  });
});
