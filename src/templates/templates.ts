import { NEW_DOCUMENT_SOURCE } from '../workspace/workspace.ts';
import { GRANTS } from './grants.ts';
import { TENDERS } from './tenders.ts';
import type { Format } from './switch.ts';

/**
 * What a new document can start from (ADR 0048), and the formats an open
 * one can be switched to. Every template is LaTeX that pdflatex compiles
 * (scripts/export-projects.ts writes each for CI to check). What the author
 * must write is in [brackets]. Pure.
 */
export interface Template {
  id: string;
  name: string;
  group: 'Papers' | 'Conferences and journals' | 'Grants' | 'Tenders';
  description: string;
  source: string;
  /** The submission pack that checks it (ADR 0047). */
  pack?: string;
  /** A style file the author must fetch from the venue. */
  styleFile?: string;
}

export const FORMATS: { id: Format; name: string; pack?: string }[] = [
  { id: 'article', name: 'Article (LaTeX’s own)' },
  { id: 'elsarticle', name: 'Elsevier (elsarticle)', pack: 'elsevier' },
  { id: 'llncs', name: 'Springer LNCS (llncs)', pack: 'lncs' },
  { id: 'IEEEtran', name: 'IEEE journal (IEEEtran)', pack: 'ieee' },
  { id: 'acmart', name: 'ACM journal (acmart)', pack: 'acm' },
  { id: 'revtex4-2', name: 'Physical Review (revtex4-2)', pack: 'aps' },
  { id: 'apa7', name: 'APA Style manuscript (apa7)', pack: 'apa' },
  { id: 'acl', name: 'ACL (ACL Rolling Review)', pack: 'acl' },
  { id: 'icml2027', name: 'ICML 2027', pack: 'icml-2027' },
  { id: 'iclr2027_conference', name: 'ICLR 2027', pack: 'iclr-2027' },
  { id: 'neurips_2026', name: 'NeurIPS 2026', pack: 'neurips-2026' },
  { id: 'tmlr', name: 'TMLR', pack: 'tmlr' },
];

const SECTIONS = String.raw`\section{Introduction}
[What is the question, and why does it matter?]

\section{Methods}
[What did you do?]

\section{Results}
[What did you find?]

\section{Discussion}
[What does it mean, and what are its limits?]
`;

const RESEARCH = String.raw`\documentclass[11pt,a4paper]{article}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{natbib}

\title{[Title]}
\author{[Name]\\{} [Department, University, City, Country]\\ \texttt{[e-mail]}}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

\noindent\textbf{Keywords:} [first], [second], [third]

${SECTIONS}
\section*{Acknowledgements}
[Who helped, and who paid.]

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{plainnat}
% \bibliography{references}

\end{document}
`;

const THESIS = String.raw`\documentclass[12pt,a4paper]{report}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{natbib}
% Many universities ask for a wider margin where the thesis is bound:
\usepackage[left=4cm,right=2.5cm,top=3cm,bottom=3cm]{geometry}

\title{[Title]}
\author{[Name]\\{} [Department, University]}
\date{A thesis submitted for the degree of [Doctor of Philosophy]\\{} [Month Year]}

\begin{document}
\maketitle

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

\chapter*{Declaration}
[The words your university asks for, usually that the work is your own.]

\chapter*{Acknowledgements}
[Who helped, and who paid.]

\tableofcontents
\listoffigures
\listoftables

\chapter{Introduction}\label{ch:introduction}
[What is the question, and why does it matter?]

\section{Aims}
[What the thesis sets out to do, and which chapter does each part.]

\chapter{Literature review}
[What is known, and what is missing.]

\chapter{Methods}
[What did you do?]

\chapter{Results}
[What did you find?]

\chapter{Discussion}
[What does it mean, and what are its limits?]

\chapter{Conclusion}
[The answer to the question in Chapter~\ref{ch:introduction}.]

\appendix
\chapter{Supplementary material}
[Data, instruments or proofs too long for the text.]

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{plainnat}
% \bibliography{references}

\end{document}
`;

const ELSEVIER = String.raw`\documentclass[preprint,12pt]{elsarticle}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}

\journal{[Journal]}

\begin{document}

\begin{frontmatter}

\title{[Title]}

\author[a]{[Name]\corref{cor1}}
\ead{[e-mail]}
\author[b]{[Name]}
\cortext[cor1]{Corresponding author}
\address[a]{[Department, University, City, Country]}
\address[b]{[Department, University, City, Country]}

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

\begin{highlights}
\item{} [A finding, in at most 85 characters]
\item{} [A second finding]
\item{} [A third finding]
\end{highlights}

\begin{keyword}
[first] \sep [second] \sep [third]
\end{keyword}

\end{frontmatter}

${SECTIONS}
\section*{CRediT authorship contribution statement}
[Name]: Conceptualization, Methodology, Writing -- original draft.
[Name]: Supervision, Writing -- review \& editing.

\section*{Declaration of competing interest}
[The authors declare that they have no known competing financial interests or
personal relationships that could have appeared to influence the work reported
in this paper.]

\section*{Funding}
[Who paid, with grant numbers, or that nobody did.]

\section*{Data availability}
[Where the data can be found, or why they cannot be shared.]

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{elsarticle-num}
% \bibliography{references}

\end{document}
`;

const LNCS = String.raw`\documentclass[runningheads]{llncs}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}

\begin{document}

\title{[Title]}
\author{[Name]\inst{1}\orcidID{[0000-0000-0000-0000]} \and
[Name]\inst{2}}
\authorrunning{[F. Author and S. Author]}
\institute{[Department, University, City, Country]\\
\email{[e-mail]} \and
[Department, University, City, Country]}
\maketitle

\begin{abstract}
[What you asked, what you did, what you found, and what it means, in 150 to
250 words.]
\keywords{[First] \and [Second] \and [Third]}
\end{abstract}

${SECTIONS}
\begin{credits}
\subsubsection{\ackname} [Who helped, and who paid.]

\subsubsection{\discintname} [The authors have no competing interests to
declare that are relevant to the content of this article.]
\end{credits}

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{splncs04}
% \bibliography{references}

\end{document}
`;

const ieee = (
  option: string,
  title: string,
  start: string
) => String.raw`\documentclass[${option}]{IEEEtran}
\usepackage{cite}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}

\begin{document}

\title{[Title]}
${title}
\maketitle

\begin{abstract}
[What you asked, what you did, what you found, and what it means, in one
paragraph of up to 250 words, with no abbreviations, equations or citations.]
\end{abstract}

\begin{IEEEkeywords}
[First], [second], [third].
\end{IEEEkeywords}

\section{Introduction}
${start}

${SECTIONS.slice(SECTIONS.indexOf('\\section{Methods}'))}
\section*{Acknowledgment}
[Who helped, and who paid.]

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{IEEEtran}
% \bibliography{references}

\end{document}
`;

const acm = (
  option: string,
  where: string
) => String.raw`\documentclass[${option}]{acmart}

% ACM sends you the right lines for these when the paper is accepted.
\setcopyright{acmlicensed}
${where}

\begin{document}

\title{[Title]}

\author{[Name]}
\orcid{0000-0000-0000-0000}
\email{[e-mail]}
\affiliation{%
  \institution{[University]}
  \city{[City]}
  \country{[Country]}}

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

% Choose the concepts at https://dl.acm.org/ccs, which writes these lines.
\ccsdesc[500]{[General concept]~[Specific concept]}
\keywords{[first], [second], [third]}

\maketitle

${SECTIONS}
\begin{acks}
[Who helped, and who paid.]
\end{acks}

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{ACM-Reference-Format}
% \bibliography{references}

\end{document}
`;

const aps = (
  journal: string,
  sections: string
) => String.raw`\documentclass[aps,${journal},reprint,superscriptaddress]{revtex4-2}

\usepackage{graphicx}
\usepackage{amsmath}

\begin{document}

\title{[Title]}

\author{[Name]}
\email[Contact author: ]{[e-mail]}
\affiliation{[Department, University, City, Country]}

\date{\today}

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

\maketitle

${sections}
\begin{acknowledgments}
[Who helped, and who paid.]
\end{acknowledgments}

% To cite, add references in the References view, then uncomment this:
% \bibliography{references}

\end{document}
`;

const apa = (
  options: string,
  who: string
) => String.raw`\documentclass[${options},natbib]{apa7}

\usepackage{graphicx}
\usepackage{amsmath}
\usepackage{booktabs}

\title{[Title]}
${who}
\abstract{[The problem, the participants, the method, the findings and what
they mean, in 250 words at most.]}
\keywords{[first], [second], [third]}

\begin{document}
\maketitle

[What is the problem, and why does it matter? The introduction has no heading
of its own.]

\section{Method}

\subsection{Participants}
[Who took part, how they were chosen, and how many.]

\subsection{Measures}
[What you measured, and how.]

\subsection{Transparency and Openness}
[How the sample size was decided, what was left out, and where the data, code
and materials are.]

\section{Results}
[What did you find?]

\section{Discussion}
[What does it mean, and what are its limits?]

% To cite, add references in the References view, then uncomment this:
% \bibliography{references}

\end{document}
`;

const venue = (
  style: string,
  after: string,
  { size = '', review = '', natbib = true } = {}
) => String.raw`\documentclass${size}{article}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
${natbib ? '\\usepackage{natbib}\n' : ''}% From the venue's page: put ${style}.sty beside this file to compile it.
\usepackage${review}{${style}}

\title{[Title]}
% The style prints no names while the paper is under review.
\author{[Name]\\{} [Department, University]\\ \texttt{[e-mail]}}

\begin{document}
\maketitle

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

${SECTIONS}
${after}
% To cite, add references in the References view, then uncomment ${natbib ? 'these:\n% \\bibliographystyle{plainnat}' : 'this:'}
% \bibliography{references}

\end{document}
`;

const ICML = String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
% From ICML's page: put icml2027.sty beside this file to compile it. It loads
% natbib, and prints no names until the paper is [accepted].
\usepackage{icml2027}

\icmltitlerunning{[Short title]}

\begin{document}
\twocolumn[
\icmltitle{[Title]}
\icmlsetsymbol{equal}{*}
\begin{icmlauthorlist}
\icmlauthor{[Name]}{equal,uni}
\icmlauthor{[Name]}{equal,lab}
\end{icmlauthorlist}
\icmlaffiliation{uni}{[Department, University, City, Country]}
\icmlaffiliation{lab}{[Company, City, Country]}
\icmlcorrespondingauthor{[Name]}{[e-mail]}
\icmlkeywords{[Machine learning], [keyword]}
\vskip 0.3in
]

% Leave the braces empty if nobody contributed equally.
\printAffiliationsAndNotice{\icmlEqualContribution}

\begin{abstract}
[What you asked, what you did, what you found, and what it means.]
\end{abstract}

${SECTIONS}
\section*{AI Disclosure Statement}
[Which AI tools were used and for what, or that none were. Every paper must
have this.]

\section*{Impact Statement}
[What the work could lead to, good and bad.]

% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{icml2027}
% \bibliography{references}

\end{document}
`;

export const TEMPLATES: readonly Template[] = [
  {
    id: 'blank',
    name: 'Blank article',
    group: 'Papers',
    description: 'A title and one empty section.',
    source: NEW_DOCUMENT_SOURCE,
  },
  {
    id: 'research',
    name: 'Research article',
    group: 'Papers',
    description: 'Abstract, keywords, and the usual four sections.',
    source: RESEARCH,
  },
  {
    id: 'thesis',
    name: 'Thesis',
    group: 'Papers',
    description:
      'report, with chapters, a title page, an abstract, contents and an appendix.',
    source: THESIS,
  },
  {
    id: 'elsevier',
    name: 'Elsevier article',
    group: 'Conferences and journals',
    description:
      'elsarticle, with highlights and the declarations it asks for.',
    source: ELSEVIER,
    pack: 'elsevier',
  },
  {
    id: 'acl',
    name: 'ACL paper',
    group: 'Conferences and journals',
    description:
      'For ACL Rolling Review (ACL, EMNLP, NAACL…): 8 pages in two columns, reviewed without names.',
    source: venue(
      'acl',
      String.raw`\section*{Limitations}
[What the work can’t show, and what it assumes. Every paper must have this.]
`,
      { size: '[11pt]', review: '[review]', natbib: false }
    ),
    pack: 'acl',
    styleFile: 'acl.sty',
  },
  {
    id: 'icml-2027',
    name: 'ICML 2027',
    group: 'Conferences and journals',
    description: '8 pages in two columns, reviewed without names.',
    source: ICML,
    pack: 'icml-2027',
    styleFile: 'icml2027.sty',
  },
  {
    id: 'iclr-2027',
    name: 'ICLR 2027',
    group: 'Conferences and journals',
    description: '9 pages, reviewed without names.',
    source: venue(
      'iclr2027_conference',
      String.raw`\section*{Reproducibility statement}
[What someone would need to repeat the work, and where it is.]

\section*{AI use statement}
[Which AI tools were used and for what, or that none were.]
`
    ),
    pack: 'iclr-2027',
    styleFile: 'iclr2027_conference.sty',
  },
  {
    id: 'neurips-2026',
    name: 'NeurIPS 2026',
    group: 'Conferences and journals',
    description: '9 pages, reviewed without names, with a checklist.',
    source: venue(
      'neurips_2026',
      String.raw`\section*{NeurIPS Paper Checklist}
[Copy the questions from the NeurIPS template, and answer each. Move this
after the references.]
`
    ),
    pack: 'neurips-2026',
    styleFile: 'neurips_2026.sty',
  },
  {
    id: 'tmlr',
    name: 'TMLR',
    group: 'Conferences and journals',
    description: 'Any length, reviewed without names.',
    source: venue('tmlr', ''),
    pack: 'tmlr',
    styleFile: 'tmlr.sty',
  },
  {
    id: 'lncs',
    name: 'Springer LNCS',
    group: 'Conferences and journals',
    description:
      'llncs, the class of the Lecture Notes in Computer Science proceedings.',
    source: LNCS,
    pack: 'lncs',
  },
  {
    id: 'ieee-journal',
    name: 'IEEE journal',
    group: 'Conferences and journals',
    description: 'IEEEtran, the class of IEEE’s Transactions, in two columns.',
    source: ieee(
      'journal',
      String.raw`\author{[Name] and [Name]%
\thanks{[Name] is with [Department, University, City, Country]
(e-mail: [e-mail]).}%
\thanks{Manuscript received [date].}}
\markboth{[Journal], Vol.~[1], No.~[1], [Month Year]}%
{[Author]: [Short title]}`,
      String.raw`\IEEEPARstart{W}{hat} [is the question, and why does it matter?]`
    ),
    pack: 'ieee',
  },
  {
    id: 'ieee-conference',
    name: 'IEEE conference',
    group: 'Conferences and journals',
    description: 'IEEEtran’s conference layout, with the authors in columns.',
    source: ieee(
      'conference',
      String.raw`\author{\IEEEauthorblockN{[Name]}
\IEEEauthorblockA{[Department]\\
{}[University, City, Country]\\
{}[e-mail]}
\and
\IEEEauthorblockN{[Name]}
\IEEEauthorblockA{[Department]\\
{}[University, City, Country]\\
{}[e-mail]}}`,
      '[What is the question, and why does it matter?]'
    ),
    pack: 'ieee',
  },
  {
    id: 'acm-journal',
    name: 'ACM journal',
    group: 'Conferences and journals',
    description: 'acmart, as ACM’s Transactions set it.',
    source: acm(
      'acmsmall',
      String.raw`\acmJournal{TOCHI}
\acmVolume{1}
\acmNumber{1}
\acmArticle{1}
\acmYear{2027}
\acmMonth{1}
\acmDOI{10.1145/0000000.0000000}`
    ),
    pack: 'acm',
  },
  {
    id: 'acm-conference',
    name: 'ACM conference',
    group: 'Conferences and journals',
    description: 'acmart’s sigconf, the proceedings’ two columns.',
    source: acm(
      'sigconf',
      String.raw`\acmConference[{[Short name]}]{[Conference]}{[Dates]}{[City, Country]}
\acmYear{2027}
\acmISBN{}
\acmDOI{10.1145/0000000.0000000}`
    ),
    pack: 'acm',
  },
  {
    id: 'aps-article',
    name: 'Physical Review article',
    group: 'Conferences and journals',
    description: 'revtex4-2, as Physical Review B sets it.',
    source: aps('prb', SECTIONS),
    pack: 'aps',
  },
  {
    id: 'aps-letter',
    name: 'Physical Review Letters',
    group: 'Conferences and journals',
    description: 'revtex4-2 for a Letter: no section headings, 3750 words.',
    source: aps(
      'prl',
      String.raw`[Say what the problem is, and why it matters to physicists in other fields.]

\emph{[Methods.]}---[What you did.]

\emph{[Results.]}---[What you found.]

\emph{[Conclusions.]}---[What it means.]
`
    ),
    pack: 'aps',
  },
  {
    id: 'apa-manuscript',
    name: 'APA manuscript',
    group: 'Conferences and journals',
    description:
      'apa7: APA Style, 7th edition, double-spaced for a journal. Tables and figures go at the end.',
    source: apa(
      'man',
      String.raw`\shorttitle{[Short title, 50 characters at most]}
\authorsnames[1,2]{[First Author], [Second Author]}
\authorsaffiliations{{[Department, University]}, {[Department, University]}}
\authornote{[Who paid, and any conflicts of interest.]

Correspondence concerning this article should be addressed to [First Author],
[address]. Email: [e-mail]}`
    ),
    pack: 'apa',
  },
  {
    id: 'apa-student',
    name: 'APA student paper',
    group: 'Papers',
    description:
      'apa7’s stu option: the course and the date it is due on the title page, tables and figures in the text.',
    source: apa(
      'stu,floatsintext',
      String.raw`\authorsnames{[Your name]}
\authorsaffiliations{{[Department, University]}}
\course{[Course number: Course name]}
\professor{[Instructor]}
\duedate{[Date]}`
    ),
  },
  ...GRANTS,
  ...TENDERS,
];
