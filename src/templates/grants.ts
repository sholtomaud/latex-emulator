import type { Template } from './templates.ts';

/**
 * Grant proposals (ADR 0049): each funder's parts under its own headings,
 * on its page. The packs in src/submission/packs/grants.ts check them, and
 * say where the rules come from. Pure.
 */

const preamble = (
  options: string,
  geometry: string,
  more = ''
) => String.raw`\documentclass[${options}]{article}
\usepackage[${geometry}]{geometry}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{booktabs}
${more}
\begin{document}
`;

const CITE = String.raw`% To cite, add references in the References view, then uncomment these:
% \bibliographystyle{plain}
% \bibliography{references}
`;

/** For funders who take the references as a part of their own. */
const CITE_APART = CITE.replace(
  '% \\bibliographystyle',
  () => '% \\clearpage\n% \\bibliographystyle'
);

/** A budget table, and a paragraph for each cost that isn't zero. */
const budget = (rows: [item: string, why: string][], currency: string) =>
  String.raw`% One row for each cost. The submission report checks that the text explains
% every row that isn't 0.
\begin{center}
\begin{tabular}{lr}
\toprule
Item & Cost (${currency}) \\
\midrule
${rows.map(([item]) => String.raw`${item} & 0 \\`).join('\n')}
\midrule
Total & 0 \\
\bottomrule
\end{tabular}
\end{center}

${rows.map(([item, why]) => String.raw`\paragraph{${item}} [${why}]`).join('\n\n')}
`;

const nih = (pages: number) => String.raw`${preamble(
  '11pt,letterpaper',
  'margin=0.5in',
  '% NIH adds page numbers itself.\n\\pagestyle{empty}\n'
)}
\section*{Project Summary}
[At most 30 lines: the aims, the methods, and why the work matters to health.]

\clearpage
\section*{Project Narrative}
[At most three sentences on why the work matters to public health.]

\clearpage
\section*{Specific Aims}
[At most one page. What is the problem, and what is not known?]

\paragraph{Aim 1.} [What will be done, and what is expected.]

\paragraph{Aim 2.} [What will be done, and what is expected.]

\clearpage
\section*{Research Strategy}
[At most ${pages} pages.]

\subsection*{Significance}
[Why does the problem matter, and what will change if the aims are met?]

\subsection*{Innovation}
[What is new in the ideas, the methods or the tools?]

\subsection*{Approach}
[For each aim: the methods, the analysis, what could go wrong, and what will
be done then.]

${CITE_APART}
\clearpage
\section*{Budget Justification}
${budget(
  [
    ['Personnel', 'Each person’s role, and how much of their time.'],
    ['Consultants', 'Who they are, for how long, and at what rate.'],
    ['Equipment', 'What it is for, and why what there is won’t do.'],
    ['Supplies', 'What will be used, by category.'],
    ['Travel', 'Where to, who goes, and why.'],
    ['Consortium costs', 'What each partner does, and its costs.'],
  ],
  'US\\$'
)}
\end{document}
`;

const NIH_BIOSKETCH = String.raw`${preamble('11pt,letterpaper', 'margin=0.5in')}
\section*{Personal Statement}
% limit: 3500 characters
[Why you are suited to your role in this project. You can cite up to four
publications.]

\section*{Honors}
\begin{itemize}
\item{} [Year: honor. List at most 15.]
\end{itemize}

\section*{Contributions to Science}
% At most five. Copy a heading and its limit for each.

\subsection*{[First contribution]}
% limit: 2000 characters
[The problem, what was found, how it changed the field, and what your part in
it was.]

\subsection*{[Second contribution]}
% limit: 2000 characters
[The problem, what was found, how it changed the field, and what your part in
it was.]

\end{document}
`;

const NSF = String.raw`${preamble('11pt,letterpaper', 'margin=1in')}
\section*{Project Summary}
% At most one page, in the third person. It is not an abstract.

\subsection*{Overview}
[What will be done, the objectives, and the methods.]

\subsection*{Intellectual Merit}
[How the work could advance knowledge.]

\subsection*{Broader Impacts}
[How the work could benefit society.]

\clearpage
\section*{Project Description}
% At most 15 pages, without web addresses.
[What will be done, and why.]

\subsection*{Objectives and Significance}
[What are the goals, and how do they relate to what is known?]

\subsection*{Plan of Work}
[What will be done, how, and how will success be judged?]

\subsection*{Broader Impacts}
[Who benefits from the work, and how.]

\subsection*{Results from Prior NSF Support}
[For support that ended in the last five years, or that you have now: the
award number, amount and dates; the title; and what came of it, under
Intellectual Merit and Broader Impacts. At most five pages.]

${CITE_APART}
\clearpage
\section*{Budget Justification}
${budget(
  [
    ['Senior personnel', 'Each person’s role and months.'],
    [
      'Other personnel',
      'Postdocs, students and technicians: how many, and for how long.',
    ],
    ['Fringe benefits', 'The rate, and what it is a share of.'],
    ['Equipment', 'What it is for, and how the price was found.'],
    ['Travel', 'Where to, who goes, and why.'],
    ['Participant support', 'For whom, and at what rate.'],
    [
      'Other direct costs',
      'Materials, publication, consultants and subawards.',
    ],
    ['Indirect costs', 'The rate, and what it is a share of.'],
  ],
  'US\\$'
)}
\clearpage
\section*{Facilities, Equipment and Other Resources}
[What the project can use, and how. Leave out sums of money.]

\clearpage
\section*{Data Management and Sharing Plan}
[At most two pages: what data there will be, the standards they follow, how
they are kept, and who can use them.]

\clearpage
\section*{Mentoring Plan}
[At most one page, if the budget pays postdocs or graduate students. If it
doesn't, delete this part.]

\end{document}
`;

const ercHeader = (
  part: string
) => String.raw`% The ERC wants this header on every page. This app can't print it, so
% uncomment these lines when you compile with pdflatex.
% \usepackage{fancyhdr}
% \pagestyle{fancy}
% \fancyhf{}
% \fancyhead[L]{[Last name]}
% \fancyhead[C]{Part ${part}}
% \fancyhead[R]{[ACRONYM]}
% \fancyfoot[C]{\thepage}
`;
const ERC_PAGE = 'left=2cm,right=2cm,top=2cm,bottom=1.5cm,footskip=20pt';

const ERC_B1 = String.raw`${preamble('11pt,a4paper', ERC_PAGE, ercHeader('B1'))}
\begin{center}
{\Large\textbf{[Title of the project]}}

[ACRONYM]
\end{center}

\noindent Principal Investigator: [Name]

\noindent Host institution: [Name]

\subsection*{Abstract}
[The abstract, word for word as in the submission form: about half a
page.]

\clearpage
\section*{Part I: Scientific Proposal}
[At most five pages, without the references. This is all the panel reads in
step 1.]

\subsection*{State of the art}
[What is known, and what is the gap?]

\subsection*{Question and objectives}
[What will you ask, and what would the answer change?]

\subsection*{Approach}
[How will you go about it, and why can it work?]

${CITE}
\clearpage
\section*{Curriculum Vitae and Track Record}
[At most four pages.]

\subsection*{Education and positions}
[Degrees and positions, with dates, and any career breaks.]

\subsection*{Achievements}
[What you have contributed to your field.]

\subsection*{Research outputs}
[Up to ten, each with a sentence on why it matters.]

\end{document}
`;

const ERC_B2 = String.raw`${preamble('11pt,a4paper', ERC_PAGE, ercHeader('B2'))}
\section*{Part II: Scientific Proposal}
[At most seven pages, without the references. Don't repeat Part I.]

\subsection*{Methodology}
[For each objective: the methods, and the first results if there are any.]

\subsection*{Work plan}
[What is done when, and by whom.]

\subsection*{Risks}
[What could fail, and what will you do then?]

${CITE}
\clearpage
\section*{Funding ID}
[Your current grants, and those you have applied for.]

\begin{center}
\begin{tabular}{llrll}
\toprule
Project & Funder & Amount & Period & Your role \\
\midrule
{}[Title] & [Funder] & [Amount] & [Dates] & [Role] \\
\bottomrule
\end{tabular}
\end{center}

\end{document}
`;

const UKRI = String.raw`${preamble('11pt,a4paper', 'margin=2cm')}
% The opportunity's page gives a word limit for each section. Write it in
% place of [n], and the submission report will count the words.

\section*{Summary}
% limit: [n] words
[What the work is, in plain English.]

\section*{Vision}
% limit: [n] words
[What you hope to achieve, why it matters, and why now.]

\section*{Approach}
% limit: [n] words
[How you will deliver it, why this way, and what could go wrong.]

\section*{Applicant and team capability to deliver}
% limit: [n] words
[One narrative CV for the whole team, in the four modules of the R\'esum\'e for
Research and Innovation.]

\subsection*{Contributions to the generation of new ideas, tools, methodologies or knowledge}
[Say who did what, and why it matters here.]

\subsection*{Contributions to the development of others and maintenance of effective working relationships}
[Say who did what, and why it matters here.]

\subsection*{Contributions to the wider research and innovation community}
[Say who did what, and why it matters here.]

\subsection*{Contributions to broader research or innovation users and audiences and towards wider societal benefit}
[Say who did what, and why it matters here.]

\section*{Resources and cost justification}
% limit: [n] words
${budget(
  [
    ['Staff', 'Who is needed, for how long, and at what level.'],
    ['Travel', 'Where to, who goes, and why.'],
    ['Equipment', 'What it is for, and why what there is won’t do.'],
    ['Facilities', 'Which, and for how long.'],
    ['Other costs', 'What for.'],
  ],
  '\\pounds'
)}
\section*{Ethics and responsible research and innovation}
% limit: [n] words
[What the ethical questions are, and how you will handle them.]

\section*{Data management and sharing}
% limit: [n] words
[How the data are kept and shared.]

\end{document}
`;

const ARC = String.raw`${preamble(
  '12pt,a4paper',
  'margin=1.5cm',
  '% RMS adds page numbers itself.\n\\pagestyle{empty}\n'
)}
\section*{Project Description}
% C1: at most seven A4 pages, the references included.

\subsection*{Project Title}
[Title]

\subsection*{Project Quality and Innovation}
[The gap or problem, what is new, the questions, the methods, and who works
together.]

\subsection*{Benefit}
[The new knowledge, and its benefit for Australia and elsewhere.]

\subsection*{Communication of Results}
[Who will hear of the results, and how.]

${CITE}
\clearpage
\section*{Budget Justification}
% D2: at most three A4 pages, with the headings of the budget table.
${budget(
  [
    ['Personnel', 'Each role, the expertise it needs, and for how long.'],
    ['Teaching relief', 'For whom, and why the project needs it.'],
    ['Travel', 'Where to, who goes, and why.'],
    ['Field research', 'Where, and what it takes.'],
    ['Equipment', 'What it is for, and why what there is won’t do.'],
    ['Maintenance', 'Consumables and running costs.'],
    ['Other', 'What for.'],
  ],
  'A\\$'
)}
\clearpage
\section*{Non-ARC Contributions}
[D3, at most two A4 pages: the time each participant gives, and what their
organisation contributes.]

\end{document}
`;

export const GRANTS: readonly Template[] = [
  {
    id: 'nih-r01',
    name: 'NIH R01',
    group: 'Grants',
    description: 'Aims, a 12-page strategy, and the budget justification.',
    source: nih(12),
    pack: 'nih-r01',
  },
  {
    id: 'nih-r21',
    name: 'NIH R21 or R03',
    group: 'Grants',
    description: 'The same parts, with a 6-page strategy.',
    source: nih(6),
    pack: 'nih-r21',
  },
  {
    id: 'nih-biosketch',
    name: 'NIH biosketch text',
    group: 'Grants',
    description: 'What to type into SciENcv, with its character limits.',
    source: NIH_BIOSKETCH,
    pack: 'nih-biosketch',
  },
  {
    id: 'nsf',
    name: 'NSF research proposal',
    group: 'Grants',
    description: 'Summary, a 15-page description, budget, and plans.',
    source: NSF,
    pack: 'nsf',
  },
  {
    id: 'erc-2027-b1',
    name: 'ERC 2027 Part B1',
    group: 'Grants',
    description: 'Starting or Consolidator: 5 pages, then 4 of CV.',
    source: ERC_B1,
    pack: 'erc-2027-b1',
  },
  {
    id: 'erc-2027-b2',
    name: 'ERC 2027 Part B2',
    group: 'Grants',
    description: 'Starting or Consolidator: 7 pages, and the funding ID.',
    source: ERC_B2,
    pack: 'erc-2027-b2',
  },
  {
    id: 'ukri',
    name: 'UKRI research grant',
    group: 'Grants',
    description: 'The Funding Service’s sections, and a narrative CV.',
    source: UKRI,
    pack: 'ukri',
  },
  {
    id: 'arc-dp27',
    name: 'ARC Discovery Projects 2027',
    group: 'Grants',
    description: 'Seven pages, and the budget justification.',
    source: ARC,
    pack: 'arc-dp27',
  },
];
