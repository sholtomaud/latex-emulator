import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, findPack } from './index.ts';
import '../../test-support/shipped-packs.ts';
import { checkPack } from '../check-pack.ts';
import { anonymousCopy } from '../anonymous-copy.ts';
import { frontMatter } from '../outline.ts';

const errors = (id: string, source: string) =>
  checkPack(findPack(id)!, {
    name: 'P',
    source,
    bibFiles: {},
    images: [],
    bstStyles: {},
  })
    .filter((f) => f.severity === 'error')
    .map((f) => f.code);

describe('the packs', () => {
  test('each has its own id, and says where and when its rules were read', () => {
    assert.strictEqual(new Set(PACKS.map((p) => p.id)).size, PACKS.length);
    for (const p of PACKS) {
      if (p.group === 'Tenders') continue;
      assert.match(p.url ?? '', /^https:\/\//, p.id);
      assert.match(p.read ?? '', /20\d\d$/, p.id);
    }
    assert.strictEqual(findPack('nope'), undefined);
  });

  test('Elsevier: a paper with its declarations has nothing to fix', () => {
    const paper = `\\documentclass{elsarticle}
\\begin{document}
\\begin{frontmatter}
\\title{T}\\author{Ada}
\\begin{abstract}Short.\\end{abstract}
\\begin{highlights}\\item A \\item B \\item C\\end{highlights}
\\begin{keyword}a \\sep b\\end{keyword}
\\end{frontmatter}
\\section{Introduction}Text.
\\section*{CRediT authorship contribution statement}Ada: all.
\\section*{Declaration of competing interest}None.
\\section*{Data availability}None used.
\\section*{Funding}None.
\\end{document}`;
    const found = checkPack(findPack('elsevier')!, {
      name: 'P',
      source: paper,
      bibFiles: {},
      images: [],
      bstStyles: {},
    });
    assert.deepStrictEqual(
      found.map((f) => f.severity).filter((s) => s !== 'info'),
      []
    );
    assert.deepStrictEqual(
      errors(
        'elsevier',
        paper.replace('\\section*{Declaration of competing interest}None.', '')
      ),
      ['pack/section']
    );
  });

  test('the machine learning venues: their style, AI statement and anonymity', () => {
    const paper = (style: string, statement: string) =>
      `\\documentclass{article}\\usepackage{${style}}\\author{Ada Lovelace}\\begin{document}\\begin{abstract}A.\\end{abstract}\\section{One}x${statement}\\end{document}`;
    const ai = '\\section*{AI use statement}None.';
    assert.deepStrictEqual(
      errors('iclr-2027', paper('iclr2027_conference', ai)),
      []
    );
    assert.deepStrictEqual(
      errors('icml-2027', paper('icml2027', ai.replace('use', 'disclosure'))),
      []
    );
    assert.deepStrictEqual(errors('icml-2027', paper('icml2027', '')), [
      'pack/section',
    ]);
    assert.deepStrictEqual(errors('tmlr', paper('tmlr', '')), []);
    assert.deepStrictEqual(
      errors(
        'neurips-2026',
        paper('neurips_2026', '\\section*{NeurIPS Paper Checklist}Yes.')
      ),
      []
    );
    assert.ok(
      errors('tmlr', paper('amsmath', '')).includes('anonymous/authors')
    );
  });

  test('the funders: a proposal without its parts, and in small type', () => {
    const bare =
      '\\documentclass{article}\\begin{document}\\section{Idea}Text.\\end{document}';
    const count = (id: string, code: string) =>
      errors(id, bare).filter((c) => c === `pack/${code}`).length;
    assert.strictEqual(count('nih-r01', 'section'), 2);
    assert.strictEqual(count('nih-r01', 'font'), 1);
    assert.strictEqual(count('nsf', 'section'), 3);
    assert.strictEqual(count('nsf', 'margins'), 0);
    assert.strictEqual(count('erc-2027-b1', 'section'), 2);
    assert.strictEqual(count('erc-2027-b2', 'section'), 2);
    assert.strictEqual(count('ukri', 'section'), 6);
    assert.strictEqual(count('ukri', 'font'), 0);
    assert.strictEqual(count('arc-dp27', 'section'), 2);
  });

  test('LNCS: its class, an abstract, keywords and a disclosure', () => {
    const codes = (source: string) =>
      checkPack(findPack('lncs')!, {
        name: 'P',
        source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      })
        .filter((f) => f.severity !== 'info')
        .map((f) => f.code);
    const paper = (cls: string, end: string, keywords = '') =>
      `\\documentclass{${cls}}\\begin{document}\\begin{abstract}A.${keywords}\\end{abstract}\\section{One}x${end}\\end{document}`;
    assert.deepStrictEqual(
      codes(
        paper(
          'llncs',
          '\\begin{credits}\\subsubsection{\\discintname} None.\\end{credits}',
          '\\keywords{a \\and b}'
        )
      ),
      []
    );
    assert.deepStrictEqual(codes(paper('article', '')), [
      'pack/class',
      'pack/keywords',
      'pack/section',
    ]);
  });

  test('ACM: its class, keywords in acmart’s way, and the acks', () => {
    const codes = (source: string) =>
      checkPack(findPack('acm')!, {
        name: 'P',
        source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      }).map((f) => `${f.severity} ${f.code}`);
    const good = codes(
      '\\documentclass{acmart}\\begin{document}\\keywords{a, b}\\maketitle\\begin{acks}X.\\end{acks}\\end{document}'
    );
    assert.ok(!good.some((c) => /^(warning|error)|section/.test(c)), `${good}`);
    const bad = codes(
      '\\documentclass{article}\\begin{document}Hi.\\end{document}'
    );
    assert.ok(bad.includes('warning pack/class'), `${bad}`);
    assert.ok(bad.includes('info pack/section'), `${bad}`);
  });

  test('ACL: the review option, limitations, and 200 words', () => {
    const paper = (options: string, rest = '\\section*{Limitations}L.') =>
      `\\documentclass{article}\\usepackage${options}{acl}\\title{T}\\author{Ada Lovelace \\And Bo Li}\\begin{document}\\maketitle\\begin{abstract}S.\\end{abstract}\\section{One}x${rest}\\end{document}`;
    assert.deepStrictEqual(errors('acl', paper('[review]')), []);
    assert.deepStrictEqual(errors('acl', paper('')), ['anonymous/authors']);
    assert.deepStrictEqual(errors('acl', paper('[review]', '')), [
      'pack/section',
    ]);
    const plain = checkPack(findPack('acl')!, {
      name: 'P',
      source: paper('[review]').replace('[review]{acl}', '{amsmath}'),
      bibFiles: {},
      images: [],
      bstStyles: {},
    }).find((f) => f.code === 'pack/style')!;
    assert.match(plain.message, /add \\usepackage\[review\]\{acl\}/);
    assert.doesNotMatch(plain.message, /look like article/);
  });

  test('ICML: its title commands are read, and can be made anonymous', () => {
    const paper = (options: string) =>
      `\\documentclass{article}\\usepackage${options}{icml2027}\\begin{document}\n\\twocolumn[\\icmltitle{T}\n\\begin{icmlauthorlist}\n\\icmlauthor{Ada Lovelace}{a}\n\\icmlauthor{Bo Li}{a}\n\\end{icmlauthorlist}\n\\icmlaffiliation{a}{London}\n\\icmlcorrespondingauthor{Ada Lovelace}{a@x.org}\n\\icmlkeywords{one, two}\n]\n\\begin{abstract}S.\\end{abstract}\\section{One}x\\section*{AI Disclosure Statement}None.\\end{document}`;
    assert.deepStrictEqual(errors('icml-2027', paper('')), []);
    assert.deepStrictEqual(errors('icml-2027', paper('[accepted]')), [
      'anonymous/style-option',
    ]);
    const front = frontMatter(paper(''));
    assert.deepStrictEqual(
      [front.title, front.authors, front.keywords],
      ['T', ['Ada Lovelace', 'Bo Li'], ['one', 'two']]
    );
    const copy = anonymousCopy(paper(''));
    assert.doesNotMatch(copy, /Ada|Bo Li|London|x\.org/);
    assert.match(
      copy,
      /\\icmlauthor\{Anonymous Authors\}\{anon\}\n\\end\{icmlauthorlist\}\n\\icmlaffiliation\{anon\}/
    );
  });

  test('APS: its class, and the acknowledgments', () => {
    const codes = (source: string) =>
      checkPack(findPack('aps')!, {
        name: 'P',
        source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      }).map((f) => `${f.severity} ${f.code}`);
    const good = codes(
      '\\documentclass{revtex4-2}\\begin{document}\\title{T}\\author{A}\\begin{abstract}S.\\end{abstract}\\maketitle\\begin{acknowledgments}X.\\end{acknowledgments}\\end{document}'
    );
    assert.ok(!good.some((c) => /^(warning|error)|section/.test(c)), `${good}`);
    const bad = codes(
      '\\documentclass{article}\\begin{document}Hi.\\end{document}'
    );
    assert.ok(bad.includes('warning pack/class'), `${bad}`);
    assert.ok(bad.includes('info pack/section'), `${bad}`);
  });

  test('APA: its class, a short abstract, and openness', () => {
    const codes = (source: string) =>
      checkPack(findPack('apa')!, {
        name: 'P',
        source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      }).map((f) => `${f.severity} ${f.code}`);
    const paper = (abstract: string) =>
      `\\documentclass[man]{apa7}\\title{T}\\shorttitle{T}\\authorsnames{A}\\authorsaffiliations{B}\\abstract{${abstract}}\\keywords{a, b}\\begin{document}\\maketitle\\section{Method}\\subsection{Transparency and Openness}X.\\end{document}`;
    const good = codes(paper('S.'));
    assert.ok(!good.some((c) => /^(warning|error)/.test(c)), `${good}`);
    const long = codes(paper('word '.repeat(251)));
    assert.ok(
      long.some((c) => c.startsWith('error pack/long-abstract')),
      `${long}`
    );
    const bad = codes(
      '\\documentclass{article}\\begin{document}Hi.\\end{document}'
    );
    assert.ok(bad.includes('warning pack/class'), `${bad}`);
    assert.ok(bad.includes('warning pack/section'), `${bad}`);
  });

  test('IEEE: its class, and the index terms', () => {
    const codes = (source: string) =>
      checkPack(findPack('ieee')!, {
        name: 'P',
        source,
        bibFiles: {},
        images: [],
        bstStyles: {},
      })
        .filter((f) => f.severity !== 'info')
        .map((f) => f.code);
    const abstract = '\\begin{abstract}A.\\end{abstract}';
    assert.deepStrictEqual(
      codes(
        `\\documentclass{IEEEtran}\\begin{document}${abstract}\\begin{IEEEkeywords}a, b, c.\\end{IEEEkeywords}\\end{document}`
      ),
      []
    );
    assert.deepStrictEqual(
      codes(
        `\\documentclass{article}\\begin{document}${abstract}\\end{document}`
      ),
      ['pack/class', 'pack/keywords']
    );
  });
});
