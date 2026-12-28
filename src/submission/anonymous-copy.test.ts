import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anonymousCopy } from './anonymous-copy.ts';
import { anonymityFindings } from './anonymity.ts';
import { parse } from '../latex/parser/parser.ts';

describe('anonymousCopy', () => {
  test('article: no names, notes or acknowledgements', () => {
    const copy = anonymousCopy(
      '\\documentclass{article}\n\\title{T\\thanks{Paid by X.}}\n\\author{Ada\\thanks{Hi} \\and Bo}\n\\begin{document}\n\\maketitle\n\\section{One}\nText.\n\\section*{Acknowledgements}\nWe thank Cy.\n\\subsection{More}\nAnd Di.\n\\section{Two}\nEnd.\n\\end{document}\n'
    );
    assert.strictEqual(
      copy,
      '\\documentclass{article}\n\\title{T}\n\\author{Anonymous Authors}\n\\begin{document}\n\\maketitle\n\\section{One}\nText.\n\\section{Two}\nEnd.\n\\end{document}\n'
    );
  });
  test('elsarticle: addresses, e-mails and author notes go too', () => {
    const copy = anonymousCopy(
      readFileSync('fixtures/elsarticle-basic/input.tex', 'utf8')
    );
    assert.doesNotMatch(copy, /Ada|Odum\}|Florida|example\.org|cortext/);
    assert.strictEqual(copy.match(/\\author/g)!.length, 1);
    assert.deepStrictEqual(parse(copy).diagnostics, []);
    assert.deepStrictEqual(anonymityFindings(copy), []);
  });
  test('acknowledgements at the end leave the bibliography alone', () => {
    const copy = anonymousCopy(
      '\\begin{document}a\n\\section*{Acknowledgments}\nx\n\\bibliographystyle{plain}\n\\bibliography{r}\n\\end{document}'
    );
    assert.strictEqual(
      copy,
      '\\begin{document}a\n\\bibliographystyle{plain}\n\\bibliography{r}\n\\end{document}'
    );
  });
  test('llncs: institutes, and the acknowledgements in its credits', () => {
    const copy = anonymousCopy(
      readFileSync('fixtures/llncs-basic/input.tex', 'utf8').replace(
        '\\end{credits}',
        '\\subsubsection{\\discintname} None.\n\\end{credits}'
      )
    );
    assert.doesNotMatch(copy, /Lovelace|Florida|\\ackname|nobody/);
    assert.match(copy, /\\begin\{credits\}\n\\subsubsection\{\\discintname\}/);
    assert.deepStrictEqual(parse(copy).diagnostics, []);
    const alone = anonymousCopy(
      '\\begin{document}\\begin{credits}\\subsubsection{\\ackname} X.\\end{credits}\\end{document}'
    );
    assert.strictEqual(
      alone,
      '\\begin{document}\\begin{credits}\\end{credits}\\end{document}'
    );
  });

  test('acmart: everything that is theirs, and the acknowledgments', () => {
    const copy = anonymousCopy(
      readFileSync('fixtures/acm-journal/input.tex', 'utf8').replace(
        '\\end{document}',
        '\\begin{acks}\nBo helped.\n\\end{acks}\nThe end.\n\\end{document}'
      )
    );
    assert.doesNotMatch(
      copy,
      /Lovelace|Babbage|Hopper|University|example\.org|0000-0002|Bo helped/
    );
    assert.match(copy, /\\author\{Anonymous Authors\}/);
    assert.match(copy, /The end\./);
    assert.deepStrictEqual(parse(copy).diagnostics, []);
  });

  test('revtex4-2: affiliations, notes and the acknowledgments', () => {
    const copy = anonymousCopy(
      readFileSync('fixtures/revtex-article/input.tex', 'utf8').replace(
        '\\date',
        '\\altaffiliation{Elsewhere}\\homepage{ada.org}\\collaboration{The Bay}\n\\date'
      )
    );
    assert.doesNotMatch(
      copy,
      /Lovelace|Babbage|Hopper|University|example\.org|Elsewhere|ada\.org|The Bay|harbour office/
    );
    assert.match(copy, /The meter is described here\./);
    assert.deepStrictEqual(parse(copy).diagnostics, []);
  });

  test('apa7: the names, places, course and author note', () => {
    const copy = anonymousCopy(
      readFileSync('fixtures/apa7-manuscript/input.tex', 'utf8').replace(
        '\\begin{document}',
        '\\course{TIDE 101}\\professor{Mary}\\leftheader{Lovelace}\n\\begin{document}'
      )
    );
    assert.doesNotMatch(
      copy,
      /Lovelace|Babbage|Hopper|University|example\.org|TIDE|Mary/
    );
    assert.match(copy, /\\abstract\{We measured/);
    assert.deepStrictEqual(parse(copy).diagnostics, []);
  });

  test('IEEEtran: the running heads and biographies go too', () => {
    const copy = anonymousCopy(
      '\\documentclass{IEEEtran}\n\\begin{document}\n\\title{T}\n\\author{Ada\\thanks{X}}\n\\markboth{J}{Ada: T}\n\\maketitle\nText.\n\\section*{Acknowledgment}\nBo.\n\\appendices\n\\section{More}\n\\begin{IEEEbiographynophoto}{Ada}was.\\end{IEEEbiographynophoto}\n\\end{document}'
    );
    assert.doesNotMatch(copy, /Ada|Bo\./);
    assert.match(copy, /\\appendices\n\\section\{More\}/);
  });
});
