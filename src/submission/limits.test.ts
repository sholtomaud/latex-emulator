import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statedLimits } from './limits.ts';

const at = (source: string) => statedLimits(source, source.indexOf('}') + 1);

test('a limit is a comment under the heading', () => {
  assert.deepStrictEqual(at('\\section{A}\n% limit: 750 words\nText'), {
    maxWords: 750,
  });
  assert.deepStrictEqual(at('\\section{A} % Limit: 3,000 characters\n'), {
    maxCharacters: 3000,
  });
  assert.deepStrictEqual(
    at('\\section{A}\\label{a}\n% Say why.\n% limit: 1.5 pages, 900 words\n'),
    { maxPages: 1.5, maxWords: 900 }
  );
  assert.deepStrictEqual(at('\\section{A}\n%limit: 1 page\n'), { maxPages: 1 });
  assert.deepStrictEqual(at('\\section{A}\r\n% limit: 30 lines\r\n'), {
    maxLines: 30,
  });
});

test('text ends the search, and other comments are no limit', () => {
  assert.strictEqual(at('\\section{A}\nText\n% limit: 750 words\n'), null);
  assert.strictEqual(at('\\section{A}\n% There is no limit: write.\n'), null);
  assert.strictEqual(at('\\section{A}'), null);
});
