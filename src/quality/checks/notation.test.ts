import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../latex/analyze.ts';
import { notation } from './notation.ts';
import { blockAt, clip } from './suspects.ts';

const tasks = (source: string) =>
  notation.tasks({ source, diagnostics: analyze(source).diagnostics });

describe('the notation check', () => {
  test('sends a suspect passage with what was found and where else the symbol is', () => {
    const first = 'Here $m$ denotes the mass of the body.';
    const second = 'Then $m$ denotes the number of samples.';
    const [task, ...rest] = tasks(`${first}\n\nNothing here.\n\n  ${second}\n`);
    assert.deepEqual(rest, []);
    assert.equal(task.text, second);
    assert.match(task.message, /<found>\n- “\$m\$”: \$m\$ is “the mass/);
    assert.match(task.message, /<elsewhere>\nHere \$m\$ denotes/);
    assert.doesNotMatch(task.message, /Nothing here/);
  });

  test('a symbol with two units, found by the letter before it', () => {
    const [task] = tasks('With $T = 5$ K.\n\nWith $T = 3$ s.');
    assert.match(task.message, /<elsewhere>\nWith \$T = 5\$ K\./);
  });

  test('two findings in one passage are one task; no findings, none', () => {
    assert.equal(tasks('\\[ y = \\alpha + \\beta \\]').length, 1);
    assert.deepEqual(tasks('Where $a$ is the length, $a > 0$.'), []);
  });

  test('blocks end at blank lines, and long ones are cut', () => {
    const src = 'one\n \ntwo\nmore\n\nthree';
    const block = (word: string) => {
      const { start, end } = blockAt(src, src.indexOf(word));
      return src.slice(start, end);
    };
    assert.deepEqual(['one', 'more', 'three'].map(block), [
      'one',
      'two\nmore',
      'three',
    ]);
    assert.equal(clip('x'.repeat(2000)).length, 1501);
  });
});
