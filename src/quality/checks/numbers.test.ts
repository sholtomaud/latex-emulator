import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../latex/analyze.ts';
import { numbers } from './numbers.ts';

const tasks = (source: string) =>
  numbers.tasks({ source, diagnostics: analyze(source).diagnostics });

const TABLE =
  '\\begin{table}\\label{t}\\begin{tabular}{lr}Hill & 5.25\\end{tabular}\\end{table}';
const QUOTES =
  'The hill had grown to more than 7 tonnes by the end of the year (Table~\\ref{t}).';
const COUNTS =
  'Of the farms we visited, three were large and 12 were small, so 14 in all.';
const NONE =
  'In 2019 the farms were visited by the authors \\cite{smith_farms_1999} again.';

describe('the numbers check', () => {
  test('sends passages with numbers, in order, with the tables they refer to', () => {
    const [counts, quotes, ...rest] = tasks(
      [NONE, COUNTS, TABLE, QUOTES].join('\n\n')
    );
    assert.deepEqual(rest, []);
    assert.equal(counts.text, COUNTS);
    assert.match(counts.message, /<found>\nNothing\.\n<\/found>$/);
    assert.equal(quotes.text, QUOTES);
    assert.match(quotes.message, /<elsewhere>\n\\begin\{table\}/);
  });

  test('says what the rules found, even in a passage too short to be prose', () => {
    const [task] = tasks('So 12 of 40 (25\\%).');
    assert.match(task.message, /12 of 40 is 30%, not 25%/);
  });
});
