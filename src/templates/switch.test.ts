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
