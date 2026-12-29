import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_WORDS, Manuscript, advice, withoutRepeats } from './overlap.ts';
import type { Overlap } from './overlap.ts';

const COPIED =
  'the growth of a farm depends on the fertiliser that reaches its driest fields';
const other = (text: string, key = 'lee') => ({
  key,
  name: 'Lee 2001',
  passages: [
    { text: 'Farms differ in many ways.', page: 2 },
    { text, page: 3 },
  ],
});
const compare = (source: string, text = `We think ${COPIED}, mostly.`) =>
  new Manuscript(source)
    .compare(other(text))
    .map((o) => ({ ...o, text: source.slice(o.start, o.end) }));

describe('Manuscript', () => {
  test('finds a shared stretch across markup and line breaks, with its page', () => {
    const [o, ...rest] = compare(
      `It is said that ${COPIED.replace('depends on', '\\emph{depends}\non')} \\cite{Lee}.`
    );
    assert.deepEqual(rest, []);
    assert.equal(o.words, 14);
    assert.equal(o.exact, true);
    assert.equal(o.page, 3);
    assert.equal(o.cited, true);
    assert.equal(o.quoted, false);
    assert.match(
      o.text,
      /^the growth of a farm \\emph\{depends\}\non.*fields$/
    );
  });

  test('a changed, added or missing word doesn’t hide it', () => {
    for (const text of [
      COPIED.replace('depends', 'relies'),
      COPIED.replace('depends', 'depends mostly'),
      COPIED.replace('depends ', ''),
    ]) {
      const [o] = compare(`Here ${text}.`);
      assert.equal(o.exact, false);
      assert.ok(o.words >= MIN_WORDS, text);
    }
  });

  test('accents and capitals don’t matter', () => {
    assert.equal(compare(`${COPIED.toUpperCase()} café`, COPIED).length, 1);
  });

  test('short or empty phrases, references and the preamble are no finding', () => {
    assert.deepEqual(
      compare('The growth of a farm depends on the weather.'),
      []
    );
    const empty = 'it is not that it was as it is in the way it had been';
    assert.deepEqual(compare(empty, empty), []);
    assert.deepEqual(
      compare(
        `\\title{${COPIED}}\\begin{document}Hi.\\begin{thebibliography}{1}\\bibitem{a} ${COPIED}\\end{thebibliography}\\end{document}`
      ),
      []
    );
  });

  test('words from different places are not one stretch', () => {
    const [a, b] = [COPIED.slice(0, 32), COPIED.slice(33)];
    assert.deepEqual(compare(`${a} the rain and the sun, and ${b}.`), []);
  });

  test('knows quotations', () => {
    const quoted = (s: string) => compare(s)[0].quoted;
    assert.equal(quoted(`He said \`\`${COPIED}''.`), true);
    assert.equal(quoted(`He said \`\`so \\emph{then} ${COPIED}''.`), true);
    assert.equal(quoted(`He said “${COPIED}”.`), true);
    assert.equal(quoted(`He said "${COPIED}".`), true);
    assert.equal(quoted(`He said \\enquote{${COPIED}}.`), true);
    assert.equal(
      quoted(`\\begin{quote}\nSo.\n\n${COPIED}\n\\end{quote}`),
      true
    );
    assert.equal(quoted(`He said \`\`yes'', and ${COPIED}.`), false);
    assert.equal(quoted(`"Yes", he said, ${COPIED}.`), false);
  });

  test('a citation counts in the same paragraph only', () => {
    assert.equal(compare(`${COPIED}.\n\nMore \\cite{lee}.`)[0].cited, false);
    assert.equal(
      new Manuscript(`${COPIED} \\cite{x}`).compare(other(COPIED, ''))[0].cited,
      false
    );
  });
});

const overlap = (over: Partial<Overlap> = {}): Overlap => ({
  start: 0,
  end: 10,
  words: 14,
  exact: true,
  key: 'lee',
  name: 'Lee 2001',
  page: 3,
  quoted: false,
  cited: false,
  ...over,
});

test('one place has one source: the one it shares most with', () => {
  const longer = overlap({ start: 5, end: 30, words: 20, key: 'kim' });
  const after = overlap({ start: 30, end: 50 });
  assert.deepEqual(withoutRepeats([after, overlap(), longer]), [longer, after]);
});

test('the advice depends on what is missing', () => {
  assert.equal(advice(overlap({ quoted: true, cited: true })), null);
  assert.match(
    advice(overlap({ quoted: true }))!,
    /^These 14 words are also in Lee 2001 \(page 3 of the file\)\. Cite it/
  );
  assert.match(advice(overlap({ cited: true }))!, /quotation marks/);
  assert.match(
    advice(overlap({ exact: false, page: null }))!,
    /^This is close to a passage in Lee 2001: 14 words are the same\. If they/
  );
});
