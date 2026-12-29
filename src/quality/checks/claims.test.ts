import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { claimList, claims, parseClaims, summaryClaims } from './claims.ts';
import type { Claim } from './claims.ts';

const ABSTRACT = 'We prove that fertiliser makes every one of the farms grow.';
const BODY =
  'Farms with more fertiliser grew by a tenth in our sample of forty farms.';
const CITED =
  'Fertiliser is known to raise the\nyield of a farm in dry seasons \\cite{lee}.';
const SOURCE = `\\begin{document}
\\begin{abstract}
${ABSTRACT}
\\end{abstract}

\\section{Results}
${BODY}

${CITED}

\\section{Conclusion}
So fertiliser is good for farms, as the forty farms in our sample show.
\\end{document}`;

const input = (source: string, readings: Claim[][] = []) => ({
  source,
  diagnostics: [],
  readings: readings.map((value, i) => ({
    check: 'claims',
    hash: `${i}`,
    value,
  })),
});
const RESULT: Claim = {
  quote: 'Farms with more fertiliser grew by a tenth',
  kind: 'result',
  support: 'shown',
};

describe('the claims check', () => {
  test('asks about each paragraph of the body, saying where it is', () => {
    const tasks = claims.tasks(input(SOURCE));
    assert.deepEqual(
      tasks.map((t) => t.text.slice(0, 5)),
      ['\\sect', 'Ferti']
    );
    assert.match(tasks[1].message, /^<paragraph section="Results">\nFert/);
  });

  test('the abstract and conclusion come with the claims of the body', () => {
    const tasks = summaryClaims.tasks(
      input(SOURCE, [[RESULT, { ...RESULT, quote: 'no longer there' }]])
    );
    assert.equal(tasks.length, 2);
    assert.match(tasks[0].message, /section="Abstract"/);
    assert.match(
      tasks[0].message,
      /<claims>\n- \[Results; result; shown\] Farms with more fertiliser grew by a tenth\n<\/claims>$/
    );
    // Asked again when what the body claims has changed.
    assert.equal(tasks[0].key, tasks[0].message);
    assert.match(
      summaryClaims.tasks(input(SOURCE))[1].message,
      /None were found\./
    );
  });

  test('an abstract alone is checked like any paragraph', () => {
    const alone = `\\begin{abstract}\n${ABSTRACT}\n\\end{abstract}`;
    assert.equal(claims.tasks(input(alone)).length, 1);
    assert.deepEqual(summaryClaims.tasks(input(alone)), []);
  });

  test('keeps only claims the paragraph makes, with a kind and support it knows', () => {
    const task = { start: 0, text: CITED, message: '' };
    const quote = 'raise the yield of a farm';
    assert.deepEqual(
      parseClaims(
        [
          { quote, kind: 'background', support: 'cited' },
          { quote: 'raise the price', kind: 'background', support: 'none' },
          { quote, kind: 'toString', support: 'cited' },
          { quote, kind: 'result', support: 'maybe' },
          { quote: ' ', kind: 'result', support: 'none' },
          null,
        ],
        task
      ),
      [
        {
          quote: 'raise the\nyield of a farm',
          kind: 'background',
          support: 'cited',
        },
      ]
    );
    assert.equal(parseClaims('none', task), null);
  });

  test('“cited” counts only where something is cited', () => {
    const [claim] = parseClaims(
      [{ ...RESULT, support: 'cited' }],
      claims.tasks(input(SOURCE))[0]
    )!;
    assert.equal(claim.support, 'none');
  });

  test('its own edit is made in the claims it keeps', () => {
    const edited = claims.reading!.edited!([RESULT], 'grew', 'grew by $&');
    assert.equal(
      (edited as Claim[])[0].quote,
      'Farms with more fertiliser grew by $& by a tenth'
    );
  });

  test('the list has every claim still in the text, in order, each in its place', () => {
    const twice = { ...RESULT, quote: 'fertiliser' };
    const list = claimList(SOURCE, [
      ...input(SOURCE, [[RESULT, twice, twice, { ...RESULT, quote: 'gone' }]])
        .readings,
      {
        check: 'summary-claims',
        hash: 'a',
        value: [{ ...RESULT, quote: ABSTRACT, support: 'none' }],
      },
    ]);
    assert.deepEqual(
      list.map((c) => SOURCE.slice(c.start, c.end)),
      [ABSTRACT, 'fertiliser', RESULT.quote, 'fertiliser']
    );
    assert.equal(list[0].support, 'none');
  });
});
