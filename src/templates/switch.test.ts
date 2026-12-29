import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEdits, switchFormat } from './switch.ts';
import type { Format } from './switch.ts';
import { parse } from '../latex/parser/parser.ts';
import { frontMatter } from '../submission/outline.ts';

const to = (source: string, format: Format) => {
  const result = switchFormat(source, format);
  const text = applyEdits(source, result.edits);
  assert.deepStrictEqual(parse(text).diagnostics, [], text);
  return { ...result, text };
};
const ARTICLE = String.raw`\documentclass[12pt,a4paper]{article}
\usepackage[authoryear,round]{natbib}
\usepackage{graphicx}
\title{Rivers \& Energy\thanks{Funded by X.}}
\author{Ada Lovelace\thanks{Corresponding author: ada@example.org}\\ Dept of Maths, London \\ \texttt{ada@example.org} \and Bo Li \\ Dept of Maths, London}
\date{1 May 2026}

\begin{document}
\maketitle

\begin{abstract}
We study $E$.
\end{abstract}

\noindent\textbf{Keywords:} rivers, energy

\section{Introduction}
Text, unchanged % with its comment
here \citep{a}.

\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}
`;
const BODY = ARTICLE.slice(
  ARTICLE.indexOf('\\section{Intro'),
  ARTICLE.indexOf('\\bibliographystyle')
);
const ELS = readFileSync('fixtures/elsarticle-basic/input.tex', 'utf8');

describe('article to elsarticle', () => {
  const { text, notes } = to(ARTICLE, 'elsarticle');
  test('the class, its options, and natbib’s as the class takes them', () => {
    assert.match(
      text,
      /^\\documentclass\[preprint,12pt,a4paper,authoryear\]\{elsarticle\}\n\\usepackage\{graphicx\}\n/
    );
    assert.doesNotMatch(text, /natbib/);
    assert.match(text, /\\bibliographystyle\{elsarticle-harv\}/);
  });
  test('the front matter: each author, a shared address once, the notes', () => {
    const front = /\\begin\{frontmatter\}[\s\S]*\\end\{frontmatter\}/.exec(
      text
    )![0];
    assert.strictEqual(
      front,
      String.raw`\begin{frontmatter}
\title{Rivers \& Energy\tnoteref{t1}}
\tnotetext[t1]{Funded by X.}
\author[a]{Ada Lovelace\corref{cor1}}
\ead{ada@example.org}
\author[a]{Bo Li}
\cortext[cor1]{Corresponding author: ada@example.org}
\address[a]{Dept of Maths, London}
\begin{abstract}
We study $E$.
\end{abstract}
\begin{keyword}
rivers \sep energy
\end{keyword}
\end{frontmatter}`
    );
    assert.doesNotMatch(text, /\\maketitle|Keywords:/);
    assert.strictEqual(text.match(/\\title/g)!.length, 1);
  });
  test('the text itself is not touched', () => {
    assert.ok(text.includes(BODY));
  });
  test('says what was changed and what to decide', () => {
    const all = notes.map((n) => n.message).join('\n');
    assert.match(all, /plainnat.*elsarticle-harv/);
    assert.match(all, /\\journal/);
  });
});

describe('elsarticle to article', () => {
  const { text } = to(ELS, 'article');
  test('the class, natbib and a style article can use', () => {
    assert.match(
      text,
      /^\\documentclass\[12pt\]\{article\}\n\\usepackage\[numbers\]\{natbib\}\n/
    );
    assert.doesNotMatch(text, /\\journal|frontmatter|\\sep|\\cortext/);
    assert.match(text, /\\bibliographystyle\{unsrtnat\}/);
  });
  test('the title block', () => {
    assert.ok(
      text.includes(
        String.raw`\author{Ada Lovelace\thanks{Corresponding author}\\ Department of Systems Ecology, University of Florida, Gainesville, USA\\ \texttt{ada@example.org} \and Howard T. Odum\\ Department of Systems Ecology, University of Florida, Gainesville, USA\\ Marine Science Institute, Port Aransas, USA}`
      ),
      text
    );
    assert.match(
      text,
      /\\maketitle\n\n\\begin\{abstract\}[\s\S]*\\end\{abstract\}\n\n\\noindent\\textbf\{Keywords:\} emergy, estuary, systems ecology\n/
    );
    assert.match(text, /\\date\{4 November 2026\}/);
  });
  test('and back again keeps the title, authors, abstract and keywords', () => {
    const back = to(text, 'elsarticle').text;
    const front = (s: string) => {
      const { title, authors, abstract, keywords } = frontMatter(s);
      return { title, authors, abstract: abstract!.text, keywords };
    };
    assert.deepStrictEqual(front(back), front(ELS));
  });
  test('no \\date prints today’s in article, so it gets an empty one', () => {
    assert.match(
      to(ELS.replace(/\\date.*\n/, ''), 'article').text,
      /\\date\{\}/
    );
  });
  test('affiliations, highlights, and what article has no place for', () => {
    const source = String.raw`\documentclass[review]{elsarticle}
\begin{document}
\begin{frontmatter}
\title{T\tnoteref{t1}}
\tnotetext[t1]{A note.}
\author[x]{Ada\fnref{f}}
\fntext[f]{Now elsewhere.}
\ead[url]{https://a.org}
\affiliation[x]{organization={Maths, Inc}, city=London, country=UK}
\begin{graphicalabstract}
Drawing.
\end{graphicalabstract}
\begin{highlights}
\item One
\end{highlights}
\end{frontmatter}
Text.
\end{document}`;
    const { text, notes } = to(source, 'article');
    assert.match(text, /\\title\{T\\thanks\{A note\.\}\}/);
    assert.match(
      text,
      /\\author\{Ada\\thanks\{Now elsewhere\.\}\\\\ Maths, Inc, London, UK\\\\ \\url\{https:\/\/a\.org\}\}/
    );
    assert.match(
      text,
      /\\section\*\{Highlights\}\n\\begin\{itemize\}\s*\\item One\s*\\end\{itemize\}/
    );
    // Kept, as a comment.
    assert.match(text, /^% \\begin\{graphicalabstract\}\n% Drawing\./m);
    assert.ok(notes.some((n) => /graphicalabstract/.test(n.message)));
    assert.ok(notes.some((n) => /double-spaced|review/.test(n.message)));
  });
});

describe('a venue’s style file on article', () => {
  test('from article: the style after the other packages', () => {
    const { text } = to(ARTICLE, 'iclr2027_conference');
    assert.match(
      text,
      /\\usepackage\{graphicx\}\n\\usepackage\{iclr2027_conference\}\n/
    );
    assert.match(text, /^\\documentclass\{article\}/);
    assert.ok(text.includes(BODY));
  });
  test('from elsarticle, and from another year or venue', () => {
    const { text } = to(ELS, 'neurips_2026');
    assert.match(text, /\\documentclass\{article\}/);
    assert.match(text, /\\usepackage\{neurips_2026\}/);
    const next = to(text, 'tmlr').text;
    assert.doesNotMatch(next, /neurips/);
    assert.match(next, /\\usepackage\{tmlr\}/);
    const plain = to(next, 'article').text;
    assert.doesNotMatch(plain, /tmlr/);
  });
});

describe('what can’t be switched', () => {
  test('the format it is in already changes nothing', () => {
    assert.deepStrictEqual(switchFormat(ELS, 'elsarticle').edits, []);
    assert.deepStrictEqual(switchFormat(ARTICLE, 'article').edits, []);
    assert.match(switchFormat(ELS, 'elsarticle').notes[0].message, /already/);
  });
  test('no class, no document, or a class it doesn’t know', () => {
    for (const source of [
      'Just text',
      '\\documentclass{article} no document',
      '\\documentclass{book}\\begin{document}x\\end{document}',
    ]) {
      const { edits, notes } = switchFormat(source, 'elsarticle');
      assert.deepStrictEqual(edits, []);
      assert.strictEqual(notes[0].severity, 'error');
    }
  });
});

describe('details that go wrong by hand', () => {
  test('an address in [brackets] is not taken for the length of a line break', () => {
    const { text } = to(
      ELS.replace('{Marine Science Institute', '{[Fill in] Institute'),
      'article'
    );
    assert.match(text, /\\\\\{\} \[Fill in\] Institute/);
  });
  const article = (preamble: string, body: string) =>
    `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
  test('no \\maketitle: the front matter opens the document', () => {
    const { text } = to(article('\\title{T}\n', 'Hello.'), 'elsarticle');
    assert.match(
      text,
      /\\begin\{document\}\n\\begin\{frontmatter\}\n\\title\{T\}\n\\end\{frontmatter\}\n\nHello\./
    );
  });
  test('numeric citations stay numeric', () => {
    const cite = '\\cite{a}\n\\bibliographystyle{plain}\n\\bibliography{r}';
    const { text } = to(article('', cite), 'elsarticle');
    assert.match(text, /\\documentclass\[preprint\]\{elsarticle\}/);
    assert.match(text, /\\bibliographystyle\{elsarticle-num\}/);
  });
  test('authblk’s \\affil becomes an address with the same label', () => {
    const { text } = to(
      article(
        '\\usepackage{authblk}\n\\title{T}\n\\author[1]{Ada}\n\\author[1,2]{Bo}\n\\affil[1]{London}\n\\affil[2]{Oslo}\n',
        '\\maketitle\nHi.'
      ),
      'elsarticle'
    );
    assert.doesNotMatch(text, /authblk|\\affil\[/);
    assert.match(text, /\\author\[a\]\{Ada\}\n\\author\[a,b\]\{Bo\}/);
    assert.match(text, /\\address\[a\]\{London\}\n\\address\[b\]\{Oslo\}/);
  });
  test('several names in one \\author are left as they are, with a note', () => {
    const { text, notes } = to(
      article('\\title{T}\\author{Ada, Bo and Cy}\n', '\\maketitle'),
      'elsarticle'
    );
    assert.match(text, /\\author\{Ada, Bo and Cy\}/);
    assert.ok(notes.some((n) => /one \\author for each/.test(n.message)));
  });
  test('page settings that would fight the new format are pointed out', () => {
    const { notes } = to(
      article('\\usepackage[margin=1in]{geometry}\n', 'x'),
      'elsarticle'
    );
    assert.ok(notes.some((n) => /geometry/.test(n.message)));
  });
});

describe('llncs', () => {
  const LLNCS = readFileSync('fixtures/llncs-basic/input.tex', 'utf8');
  const front = (s: string) => {
    const { title, authors, abstract, keywords } = frontMatter(s);
    return { title, authors, abstract: abstract!.text, keywords };
  };
  test('from article: names, institutes, and numbered citations', () => {
    const { text, notes } = to(ARTICLE, 'llncs');
    assert.ok(
      text.includes(String.raw`\title{Rivers \& Energy\thanks{Funded by X.}}
\author{Ada Lovelace\thanks{Corresponding author: ada@example.org} \and Bo Li}
\institute{Dept of Maths, London\\ \email{ada@example.org}}
\maketitle
\begin{abstract}
We study $E$.
\keywords{rivers \and energy}
\end{abstract}`),
      text
    );
    assert.match(
      text,
      /^\\documentclass\[runningheads\]\{llncs\}\n\\usepackage\[numbers\]\{natbib\}/
    );
    assert.match(text, /\\bibliographystyle\{splncs04\}/);
    assert.ok(text.includes(BODY));
    assert.ok(!notes.some((n) => /textual/.test(n.code)));
  });
  test('to elsarticle and back keeps the title page', () => {
    const there = to(LLNCS, 'elsarticle').text;
    assert.deepStrictEqual(front(there), front(LLNCS));
    const back = to(there, 'llncs').text;
    assert.deepStrictEqual(front(back), front(LLNCS));
    assert.match(
      back,
      /Ada Lovelace\\inst\{1\}\\orcidID\{0000-0001-2345-6789\}/
    );
    assert.match(back, /Howard T\. Odum\\inst\{1,2\}/);
  });
  test('to article: its theorems, with amsthm, and the credits as sections', () => {
    const { text } = to(LLNCS, 'article');
    assert.match(
      text,
      /\\usepackage\{amsthm\}\n\\newtheorem\{theorem\}\{Theorem\}\n/
    );
    assert.doesNotMatch(text, /\\qed|credits|\\ackname|titlerunning/);
    assert.match(text, /\\section\*\{Acknowledgements\}/);
    assert.match(text, /\\bibliographystyle\{plain\}/);
  });
  const paper = (body: string, preamble = '') =>
    `\\documentclass{llncs}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
  test('e-mail addresses go to whoever they belong to', () => {
    const { text } = to(
      paper(
        '\\title{T}\n\\subtitle{S}\n\\author{A\\fnmsep\\inst{1} \\and B\\inst{1} \\and \\and C\\inst{2}}\n\\institute{X,\\\\ \\email{a@x.org, b@x.org} \\and Y \\url{https://y.org} \\email{c@y.org}}\n\\maketitle\nHi.\\begin{claim}Yes.\\end{claim}'
      ),
      'article'
    );
    assert.ok(
      text.includes(
        String.raw`\author{A\\ X\\ \texttt{a@x.org} \and B\\ X\\ \texttt{b@x.org} \and C\\ Y\\ \texttt{c@y.org}\\ \url{https://y.org}}`
      ),
      text
    );
    assert.match(text, /\\title\{T: S\}/);
    assert.match(text, /\\usepackage\{url\}/);
    assert.match(text, /\\newtheorem\*\{claim\}\{Claim\}/);
  });
  test('one institute is everybody’s; with no title page, nothing is made', () => {
    const { text } = to(
      paper(
        '\\title{T}\\author{A \\and B}\\institute{X}\\maketitle\\begin{abstract}Z\\end{abstract}'
      ),
      'article'
    );
    assert.match(text, /\\author\{A\\\\ X \\and B\\\\ X\}/);
    assert.doesNotMatch(
      to(paper('Hi.', '\\newtheorem{fact}{Fact}\n'), 'article').text,
      /\\maketitle|\\title|amsthm/
    );
  });
  test('what the class defines is not defined again', () => {
    const { text, notes } = to(
      '\\documentclass{article}\n\\usepackage{amsmath,amsthm}\n\\usepackage{natbib}\n\\theoremstyle{definition}\n\\newtheorem{lemma}{Lemma}\n\\newtheorem{fact}{Fact}\n\\begin{document}\n\\title{T}\\author{A\\\\ \\texttt{a@b.org}}\\maketitle\n\\begin{lemma}x\\end{lemma}\\citet{k}\n\\end{document}\n',
      'llncs'
    );
    assert.doesNotMatch(text, /amsthm|theoremstyle|\{lemma\}\{Lemma\}/);
    assert.match(text, /\\newtheorem\{fact\}\{Fact\}/);
    assert.match(text, /\\institute\{\\email\{a@b\.org\}\}/);
    const codes = notes.map((n) => n.code);
    assert.ok(codes.includes('switch/theorem-style'));
    assert.ok(codes.includes('switch/textual-citations'));
  });
  test('highlights and links have a place, if only as a comment', () => {
    const els = String.raw`\documentclass{elsarticle}
\begin{document}
\begin{frontmatter}
\title{T}
\author{A}
\ead[url]{https://a.org}
\begin{highlights}
\item One
\end{highlights}
\end{frontmatter}
Text.
\end{document}`;
    const { text, notes } = to(els, 'llncs');
    assert.match(text, /^% \\item One/m);
    assert.match(text, /\\institute\{\\url\{https:\/\/a\.org\}\}/);
    assert.ok(
      notes.some((n) => /llncs has no place for highlights/.test(n.message))
    );
  });
});

describe('IEEEtran', () => {
  const read = (name: string) =>
    readFileSync(`fixtures/ieee-${name}/input.tex`, 'utf8');
  test('from article: \\thanks says where each author is', () => {
    const { text } = to(ARTICLE, 'IEEEtran');
    assert.ok(
      text.includes(String.raw`\title{Rivers \& Energy\thanks{Funded by X.}}
\author{Ada Lovelace and Bo Li%
\thanks{Ada Lovelace is with Dept of Maths, London (e-mail: ada@example.org).}%
\thanks{Corresponding author: ada@example.org}%
\thanks{Bo Li is with Dept of Maths, London.}}
\maketitle

\begin{abstract}
We study $E$.
\end{abstract}

\begin{IEEEkeywords}
rivers, energy.
\end{IEEEkeywords}`),
      text
    );
    assert.match(text, /^\\documentclass\[journal,a4paper\]\{IEEEtran\}/);
    assert.match(text, /\\bibliographystyle\{IEEEtran\}/);
    // And back again.
    const back = frontMatter(to(text, 'article').text);
    assert.deepStrictEqual(back.authors, ['Ada Lovelace', 'Bo Li']);
    assert.deepStrictEqual(back.keywords, ['rivers', 'energy']);
    assert.match(to(text, 'article').text, /London\\\\ \\texttt\{ada@example/);
  });
  test('a journal paper to article: proofs, appendices and the first letter', () => {
    const { text } = to(read('journal'), 'article');
    assert.match(
      text,
      /\\author\{Ada Lovelace\\thanks\{Manuscript received 1 November 2026\.\}\\\\ Department of Tides, University of the Bay \\and Grace Hopper \\and Mary Somerville\}/
    );
    assert.match(text, /\\begin\{proof\}\nEnergy[^]*\\end\{proof\}/);
    assert.match(text, /\\usepackage\{amsthm\}/);
    assert.match(text, /\nEstuaries collect/);
    assert.match(text, /\\appendix\n\\section\{The Meter\}/);
    assert.doesNotMatch(text, /IEEE|markboth/);
    assert.doesNotMatch(to(read('journal'), 'llncs').text, /amsthm/);
  });
  test('a conference paper’s columns, and marks on names', () => {
    assert.match(
      to(read('conference'), 'article').text,
      /\\author\{Ada Lovelace\\\\ Department of Tides, University of the Bay\\\\ \\texttt\{ada@example\.org\} \\and Grace Hopper/
    );
    const marked = String.raw`\documentclass[conference]{IEEEtran}
\begin{document}
\title{T}
\author{\IEEEauthorblockN{A One\IEEEauthorrefmark{1}, B Two\IEEEauthorrefmark{2} and C Three\IEEEauthorrefmark{2}}
\IEEEauthorblockA{\IEEEauthorrefmark{1}X\\ Email: a@x.org}
\IEEEauthorblockA{\IEEEauthorrefmark{2}Y\\ \{b@y.org, c@y.org\}}}
\maketitle
\begin{IEEEbiography}{A One}was.\end{IEEEbiography}
\appendix[More]
Text.
\end{document}`;
    const { text, notes } = to(marked, 'article');
    assert.ok(
      text.includes(
        String.raw`\author{A One\\ X\\ \texttt{a@x.org} \and B Two\\ Y\\ \texttt{b@y.org} \and C Three\\ Y\\ \texttt{c@y.org}}`
      ),
      text
    );
    assert.match(text, /\\appendix\n\\section\{More\}/);
    assert.ok(notes.some((n) => n.code === 'switch/biography'));
    assert.match(to(text, 'IEEEtran').text, /A One, B Two, and C Three%/);
    assert.match(to(text, 'IEEEtran').text, /\\appendices\n/);
  });
  test('from llncs and back: ORCID iDs, e-mails and theorems', () => {
    const llncs = readFileSync('fixtures/llncs-basic/input.tex', 'utf8');
    const there = to(llncs, 'IEEEtran').text;
    assert.match(there, /e-mail: [^)]*\\protect\\url\{https:\/\/orcid\.org/);
    assert.match(
      to(there, 'llncs').text,
      /Ada Lovelace(\\inst\{1\})?\\orcidID\{0000-0001-2345-6789\}/
    );
    // amsthm changes \\newtheorem, so it comes before the first.
    assert.match(
      to(read('journal'), 'article').text,
      /\\usepackage\{amsthm\}\n\\newtheorem\{theorem\}/
    );
  });
  test('notes nobody is named in are the first author’s', () => {
    const { text } = to(
      '\\documentclass{IEEEtran}\n\\begin{document}\n\\author{A Li and B Li\\thanks{Received in May.}\\thanks{The Lis are equal.}}\\maketitle\nHi.\n\\end{document}',
      'article'
    );
    assert.match(text, /A Li\\thanks\{Received in May\.\}\\thanks\{The Lis/);
  });
});

describe('acmart', () => {
  const read = (name: string) =>
    readFileSync(`fixtures/${name}/input.tex`, 'utf8');
  test('from article: each author on their own, with their affiliation', () => {
    const { text, notes } = to(
      ARTICLE.replace('{graphicx}', '{graphicx,cite}'),
      'acmart'
    );
    assert.match(
      text,
      /^\\documentclass\[acmsmall\]\{acmart\}\n\\usepackage\{graphicx\}\n/
    );
    assert.ok(
      text.includes(String.raw`\title{Rivers \& Energy}
\titlenote{Funded by X.}
\author{Ada Lovelace}
\authornote{Corresponding author: ada@example.org}
\email{ada@example.org}
\affiliation{%
  \institution{Dept of Maths}
  \city{London}
  \country{[Country]}}`) ||
        text.includes(String.raw`  \institution{Dept of Maths}
  \city{[City]}
  \country{London}}`),
      text
    );
    assert.match(
      text,
      /\\end\{abstract\}\n\\keywords\{rivers, energy\}\n\\maketitle/
    );
    assert.match(text, /\\bibliographystyle\{ACM-Reference-Format\}/);
    assert.deepStrictEqual(
      notes.filter((n) => n.severity === 'warning').map((n) => n.code),
      ['switch/ccs-concepts', 'switch/acm-journal']
    );
    const back = to(text, 'article').text;
    assert.deepStrictEqual(frontMatter(back).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
    assert.match(back, /\\bibliographystyle\{plainnat\}/);
  });
  test('a journal paper to article, IEEEtran and llncs', () => {
    const journal = read('acm-journal');
    const { text, notes } = to(journal, 'article');
    assert.match(
      text,
      /\\usepackage\{amsthm\}\n\\newtheorem\{theorem\}\{Theorem\}\[section\]/
    );
    assert.match(
      text,
      /\\author\{Ada Lovelace\\\\ University of the Bay, Tideford, Australia\\\\ \\texttt\{ada@example\.org\}\\\\ \\url\{https:\/\/orcid\.org\/0000/
    );
    assert.match(text, /^% \\ccsdesc\[500\]/m);
    assert.doesNotMatch(text, /^\\(acm|ccs|setcopyright|settop)|CCSXML|short/m);
    assert.ok(notes.some((n) => /the CCS concepts/.test(n.message)));
    assert.match(to(journal, 'IEEEtran').text, /Ada Lovelace is with/);
    // llncs has theorems of its own, and so has acmart.
    assert.doesNotMatch(to(journal, 'llncs').text, /newtheorem/);
    assert.doesNotMatch(to(read('llncs-basic'), 'acmart').text, /newtheorem/);
  });
  test('what only acmart has becomes what every class has', () => {
    const { text, notes } = to(
      String.raw`\documentclass[sigconf]{acmart}
\usepackage{amsthm}
\citestyle{acmauthoryear}
\begin{document}
\title{T}\subtitle{S}
\author{A Li}\authornote{Equal.}
\author{B Li}\authornotemark[1]\authornotemark[9]
\affiliation{\institution{U}\country{K}}
\begin{teaserfigure}\includegraphics{a}\Description{A bay.}\end{teaserfigure}
\maketitle
\begin{printonly}In print.\end{printonly}
$$\text{a}$$ \setcitestyle{square}
\begin{lemma}L.\end{lemma}
\begin{acks}Bo.\end{acks}
\end{document}`,
      'article'
    );
    assert.match(text, /\\title\{T: S\}/);
    assert.match(
      text,
      /\\author\{A Li\\thanks\{Equal\.\}\\\\ U, K \\and B Li\\thanks\{Equal\.\}\\\\ U, K\}/
    );
    assert.match(
      text,
      /\\usepackage\{amsmath\}\n\\usepackage\{graphicx\}\n\\newtheorem\{theorem\}\{Theorem\}\[section\]\n\\newtheorem\{lemma\}\[theorem\]\{Lemma\}/
    );
    assert.match(
      text,
      /\\begin\{figure\}\\includegraphics\{a\}\\end\{figure\}/
    );
    assert.match(text, /\\section\*\{Acknowledgments\}Bo\./);
    assert.doesNotMatch(text, /printonly|citestyle|Description/);
    assert.ok(notes.some((n) => n.code === 'switch/citation-style'));
  });
  test('no title page, highlights, and other links', () => {
    const { text } = to(
      '\\documentclass{elsarticle}\n\\begin{document}\n\\begin{frontmatter}\n\\author{A Li}\n\\ead[url]{https://a.org}\n\\address{X}\n\\begin{highlights}\\item One\\end{highlights}\n\\end{frontmatter}\nHi.\n\\end{document}',
      'acmart'
    );
    assert.match(
      text,
      /\\author\{A Li\}\n\\authornote\{\\url\{https:\/\/a\.org\}\}/
    );
    assert.match(text, /\\institution\{X\}\n {2}\\city\{\[City\]\}/);
    assert.match(text, /^% \\item One/m);
    assert.match(
      to(
        '\\documentclass{acmart}\n\\begin{document}\nHi.\n\\end{document}',
        'article'
      ).text,
      /Hi\./
    );
  });
});

describe('revtex4-2', () => {
  const read = (name: string) =>
    readFileSync(`fixtures/${name}/input.tex`, 'utf8');
  test('from article, and back', () => {
    const { text, notes } = to(ARTICLE, 'revtex4-2');
    assert.match(
      text,
      /^\\documentclass\[aps,prb,reprint,superscriptaddress[^\]]*\]\{revtex4-2\}\n/
    );
    assert.match(
      text,
      /\\author\{Ada Lovelace\}\n\\email\{ada@example\.org\}\n\\thanks\{Corresponding[^\n]*\n\\affiliation\{Dept of Maths, London\}/
    );
    assert.match(
      text,
      /\\keywords\{rivers, energy\}\n\\maketitle\n% Funded by X\./
    );
    assert.match(text, /\\bibliographystyle\{apsrev4-2\}/);
    assert.ok(notes.some((n) => n.code === 'switch/aps-journal'));
    const back = to(text, 'article').text;
    assert.deepStrictEqual(frontMatter(back).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
  });
  test('a paper to article: its style is named, and its own environments go', () => {
    const { text } = to(
      read('revtex-article')
        .replace('[aps,', '[aps,amsmath,')
        .replace('\\appendix', '\\appendix*')
        .replace('\\title', '\\preprint{P-1}\\title')
        .replace(
          'We thank',
          '\\squeezetable\\textcite{a} \\onlinecite[p.~2]{b} We thank'
        ),
      'article'
    );
    assert.match(
      text,
      /\\bibliographystyle\{unsrtnat\}\n\\bibliography\{refs\}|\\bibliographystyle\{plainnat\}\n\\bibliography\{refs\}/
    );
    assert.match(text, /\\usepackage\{amsmath\}/);
    assert.match(text, /\\section\*\{Acknowledgments\}/);
    assert.match(text, /\\citet\{a\} \\citealp\[p\.~2\]\{b\} We thank/);
    assert.match(text, /^% \\preprint\{P-1\}/m);
    assert.doesNotMatch(
      text,
      /ruledtabular|squeezetable|appendix\*|\\affiliation/
    );
    assert.deepStrictEqual(frontMatter(text).authors, [
      'Ada Lovelace',
      'Charles Babbage',
      'Grace Hopper',
    ]);
  });
  test('from elsarticle: highlights are kept as a comment', () => {
    const { text } = to(
      '\\documentclass{elsarticle}\n\\begin{document}\n\\begin{frontmatter}\n\\title{T}\n\\author{A Li}\n\\ead[url]{https://a.org}\n\\begin{highlights}\\item One\\end{highlights}\n\\end{frontmatter}\nHi.\n\\end{document}',
      'revtex4-2'
    );
    assert.match(
      text,
      /\\author\{A Li\}\n\\homepage\{https:\/\/a\.org\}\n\\noaffiliation\n\\maketitle/
    );
    assert.match(text, /^% \\item One/m);
    assert.match(
      to(
        '\\documentclass{revtex4-2}\n\\begin{document}\nHi.\n\\end{document}',
        'llncs'
      ).text,
      /Hi\./
    );
  });
});

describe('apa7', () => {
  const MAN = readFileSync('fixtures/apa7-manuscript/input.tex', 'utf8');
  test('from article, and back', () => {
    const { text } = to(ARTICLE, 'apa7');
    assert.match(text, /^\\documentclass\[man,natbib,12pt,a4paper\]\{apa7\}\n/);
    assert.match(
      text,
      /\\shorttitle\{Rivers \\& Energy\}\n\\authorsnames\{Ada Lovelace, Bo Li\}\n\\authorsaffiliations\{\{Dept of Maths, London\}\}\n\\authornote\{Corresponding author: ada@example\.org\n\nCorrespondence concerning[^\n]*\n\nFunded by X\.\}\n\\abstract\{We study \$E\$\.\}\n\\keywords\{rivers, energy\}\n/
    );
    assert.doesNotMatch(text, /usepackage\[[^\]]*\]\{natbib/);
    assert.match(text, /\\bibliographystyle\{apacite\}/);
    const front = frontMatter(text);
    assert.deepStrictEqual(front.authors, ['Ada Lovelace', 'Bo Li']);
    assert.strictEqual(front.abstract!.text, 'We study E.');
    const back = to(text, 'article').text;
    assert.match(back, /\\usepackage\[authoryear[^\]]*\]\{natbib\}/);
    assert.match(back, /\\bibliographystyle\{plainnat\}/);
    assert.deepStrictEqual(frontMatter(back).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
  });
  test('to article: numbered affiliations, notes, and what it loaded', () => {
    const { text } = to(
      MAN.replace('Ada Lovelace is now', '\\addORCIDlink{Ada}{0000} is now')
        .replace('\\end{table}', '\\tablenote{By hand.}\\end{table}')
        .replace('\\begin{document}', '\\note{Draft}\n\\begin{document}'),
      'article'
    );
    assert.match(
      text,
      /\\thanks\{Ada, ORCID 0000 is now[^\n]*Department of Tides, University of the Bay \\and Grace Hopper\\\\ Department of Tides, University of the Bay\\\\ Harbour Office \\and Charles Babbage\\\\ Harbour Office\}/
    );
    assert.match(text, /\\usepackage\{booktabs\}/);
    assert.match(text, /\\noindent\\textit\{Note\.\} By hand\./);
    assert.match(text, /^% \\note\{Draft\}/m);
    assert.match(text, /\\bibliographystyle\{plainnat\}\n\\bibliography/);
  });
  test('from elsarticle: a long title, marks, a web page, highlights', () => {
    const { text, notes } = to(
      '\\documentclass{elsarticle}\n\\begin{document}\n\\begin{frontmatter}\n\\title{A title that is much too long to stand at the top of every page}\n\\author[a,b]{A Li}\n\\ead[url]{https://a.org}\n\\author[b]{B Li}\n\\author{C Li}\n\\address[a]{X, Y}\n\\address[b]{Z}\n\\begin{highlights}\\item One\\end{highlights}\n\\end{frontmatter}\nHi.\n\\end{document}',
      'apa7'
    );
    assert.match(text, /\\shorttitle\{\[Short title\]\}/);
    assert.ok(notes.some((n) => n.code === 'switch/running-head'));
    assert.match(
      text,
      /\\authorsnames\[\{1,2\},2,\{~\}\]\{A Li, B Li, C Li\}\n\\authorsaffiliations\{\{X, Y\}, Z\}/
    );
    assert.match(text, /A Li: \\url\{https:\/\/a\.org\}/);
    assert.match(text, /^% \\item One/m);
  });
  test('without authors, or without a title', () => {
    // apa7 can't compile without a running head.
    assert.match(
      to(
        '\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}',
        'apa7'
      ).text,
      /\{apa7\}\n\\title\{\[Title\]\}\n\\shorttitle\{\[Title\]\}\n\n\\begin/
    );
    const paper = (rest: string) =>
      `\\documentclass[man]{apa7}\n${rest}\\begin{document}\n\\maketitle\nHi.\n\\end{document}`;
    assert.match(
      to(paper('\\title{T}\\authornote{Paid by X.}\n'), 'elsarticle').text,
      /^% Paid by X\./m
    );
    assert.match(
      to(
        '\\documentclass{article}\n\\author{A}\n\\begin{document}\n\\maketitle\n\\end{document}',
        'apa7'
      ).text,
      /\\title\{\[Title\]\}\n\\shorttitle\{\[Title\]\}\n\\authorsnames\{A\}\n\\authorsaffiliations\{\{\[Department, University\]\}\}/
    );
  });
});

describe('ACL', () => {
  test('from article, and back', () => {
    const { text, notes } = to(ARTICLE, 'acl');
    assert.match(
      text,
      /^\\documentclass\[11pt\]\{article\}\n\\usepackage\{graphicx\}\n\\usepackage\[review\]\{acl\}\n/
    );
    assert.match(text, /\\\\ Dept of Maths, London[^\n]* \\And Bo Li/);
    assert.doesNotMatch(text, /natbib|bibliographystyle/);
    assert.deepStrictEqual(frontMatter(text).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
    assert.ok(notes.some((n) => /acl\.sty/.test(n.message)));
    const back = to(text, 'article').text;
    assert.match(back, /\\usepackage\[authoryear\]\{natbib\}/);
    assert.match(back, /\\bibliographystyle\{plainnat\}\n\\bibliography/);
    assert.doesNotMatch(back, /\{acl\}|\\And/);
    assert.deepStrictEqual(frontMatter(back).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
  });
  test('to another conference, whose style has no page here', () => {
    const { text } = to(to(ARTICLE, 'acl').text, 'neurips_2026');
    assert.match(text, /\\usepackage\{neurips_2026\}/);
    assert.match(text, /\\bibliographystyle\{plainnat\}/);
    assert.doesNotMatch(text, /\{acl\}/);
  });
});

describe('ICML', () => {
  test('from article: the title page in ICML’s commands, and back', () => {
    const { text, notes } = to(ARTICLE, 'icml2027');
    assert.match(
      text,
      /^\\documentclass\{article\}\n\\usepackage\{graphicx\}\n\\usepackage\{icml2027\}\n/
    );
    assert.match(
      text,
      /\\twocolumn\[\n\\icmltitle\{[^\n]*\}\n\\icmlsetsymbol\{equal\}\{\*\}\n\\begin\{icmlauthorlist\}\n\\icmlauthor\{Ada Lovelace\}\{inst1\}/
    );
    assert.match(text, /\\printAffiliationsAndNotice\{\}/);
    assert.match(text, /\\bibliographystyle\{icml2027\}/);
    assert.doesNotMatch(text, /\\maketitle|\\title\{|\\author\{/);
    assert.ok(notes.some((n) => /icml2027\.sty/.test(n.message)));
    assert.deepStrictEqual(frontMatter(text).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
    const back = to(text, 'article').text;
    assert.match(back, /\\bibliographystyle\{plainnat\}/);
    assert.doesNotMatch(back, /icml/);
    assert.deepStrictEqual(frontMatter(back).authors, [
      'Ada Lovelace',
      'Bo Li',
    ]);
    assert.strictEqual(frontMatter(back).title, frontMatter(ARTICLE).title);
  });
  test('equal contribution, keywords, and an author without an address', () => {
    const { text, notes } = to(
      '\\documentclass{article}\\title{T\\thanks{Paid by X.}}\\author{A\\thanks{Equal contribution.} \\and B}\\begin{document}\\maketitle\n\nKeywords: one, two\n\nHi.\\end{document}',
      'icml2027'
    );
    assert.match(
      text,
      /\\icmlauthor\{A\}\{equal,inst1\}\n\\icmlauthor\{B\}\{inst1\}/
    );
    assert.match(text, /\\icmlcorrespondingauthor\{A\}\{\[e-mail\]\}/);
    assert.match(text, /\\icmlkeywords\{one, two\}/);
    assert.match(
      text,
      /\\printAffiliationsAndNotice\{\\icmlEqualContribution\}/
    );
    assert.match(text, /^% Paid by X\.$/m);
    assert.deepStrictEqual(
      notes.filter((n) => n.code === 'switch/affiliation').length,
      2
    );
    const back = to(text, 'elsarticle').text;
    assert.match(back, /Equal contribution/);
    assert.match(back, /one\\sep two|one \\sep two/);
  });
  test('last year’s style becomes this year’s, and nothing else', () => {
    const { text } = to(
      '\\documentclass{article}\\usepackage[accepted]{icml2025}\\begin{document}\\twocolumn[\\icmltitle{T}]Hi\\bibliographystyle{icml2025}\\end{document}',
      'icml2027'
    );
    assert.match(text, /\\usepackage\{icml2027\}/);
    assert.match(text, /\\twocolumn\[\\icmltitle\{T\}\]Hi/);
    assert.match(text, /\\bibliographystyle\{icml2027\}/);
  });
});
