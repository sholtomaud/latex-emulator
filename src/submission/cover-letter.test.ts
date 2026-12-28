import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { coverLetter } from './cover-letter.ts';
import { parse } from '../latex/parser/parser.ts';

const PAPER =
  '\\documentclass{elsarticle}\\usepackage{amsmath}\\usepackage{graphicx}\\journal{Energy \\& Fuels}\\begin{document}\\begin{frontmatter}\\title{Emergy \\& Eco\\-nomics}\\author{Ada Lovelace}\\author{Bo Li}\\begin{abstract}We study $E=mc^2$. It is 5\\% better. Third.\\end{abstract}\\end{frontmatter}\\end{document}';

describe('coverLetter', () => {
  test('a letter from the title, journal, authors and abstract', () => {
    const letter = coverLetter(PAPER, 'Elsevier');
    assert.match(letter, /\\documentclass\[11pt,a4paper\]\{article\}/);
    // Its math packages come along; the others don't.
    assert.match(letter, /\\usepackage\{amsmath\}/);
    assert.doesNotMatch(letter, /graphicx/);
    assert.match(letter, /``Emergy \\& Eco\\-nomics''/);
    assert.match(letter, /\\emph\{Energy \\& Fuels\}/);
    // The abstract's LaTeX, not its text: math and escapes survive.
    assert.match(letter, /We study \$E=mc\^2\$\. It is 5\\% better\. Third\./);
    assert.match(letter, /Ada Lovelace\b[\s\S]*on behalf of all the authors/);
    assert.deepStrictEqual(parse(letter).diagnostics, []);
  });
  test('no line break takes the brackets after it for a length', () => {
    assert.doesNotMatch(coverLetter(PAPER, 'Elsevier'), /\\\\\s*\[/);
  });
  test('what only the author knows is left in brackets', () => {
    const letter = coverLetter(
      '\\documentclass{article}\\begin{document}x\\end{document}',
      'Elsevier'
    );
    for (const gap of ['[Title]', '[Journal]', '[Your name]', '[Say what'])
      assert.ok(letter.includes(gap), gap);
    assert.doesNotMatch(letter, /on behalf of/);
    assert.deepStrictEqual(parse(letter).diagnostics, []);
  });
});
