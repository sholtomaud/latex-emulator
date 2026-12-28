import type { TextEdit } from '../changes/changes.ts';
import { escapeText } from '../convert/escape.ts';
import { packageOptions } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import { outline, sectionEnd } from '../submission/outline.ts';
import { MATRIX } from './compliance.ts';
import type { Requirement } from './requirements.ts';

/**
 * A tender's requirements as LaTeX (ADR 0072): the compliance matrix, and a
 * response with a place for every answer. Each requirement has a label; the
 * matrix refers to it, so the section numbers in it are always right. Pure.
 */

/** "3.3(a)" → "req:3-3-a". */
export const labelOf = (id: string): string =>
  `req:${id.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** Rows that fit a page: a tabular can't break over two. */
const ROWS = 12;

export function matrixTables(requirements: Requirement[]): string {
  const tables: string[] = [];
  for (let i = 0; i < requirements.length; i += ROWS)
    tables.push(String.raw`\noindent
\begin{tabular}{p{0.08\textwidth}p{0.54\textwidth}p{0.11\textwidth}p{0.13\textwidth}}
\toprule
No. & Requirement & Kind & Answered in \\
\midrule
${requirements
  .slice(i, i + ROWS)
  .map(
    (r) =>
      String.raw`${guard(escapeText(r.id))} & ${escapeText(r.text)} & ${r.kind === 'must' ? 'Must' : 'Should'} & \ref{${labelOf(r.id)}} \\`
  )
  .join('\n')}
\bottomrule
\end{tabular}`);
  return tables.join('\n\n');
}

/** A [ after a rule or \\ would be read as a length. */
const guard = (text: string) => (text.startsWith('[') ? `{}${text}` : text);

const HEADING = '\\section{Compliance matrix}';

/** The matrix put at the end, or in place of the one that is there. */
export function addMatrix(
  source: string,
  requirements: Requirement[]
): TextEdit[] {
  const { sections } = outline(source);
  const text = `${HEADING}\n${matrixTables(requirements)}`;
  const old = sections.find((s) => MATRIX.test(s.title));
  const { root } = parse(source);
  const doc = root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  const edits: TextEdit[] = [];
  // Its rules are booktabs's.
  if (doc && packageOptions(root.children, 'booktabs') === null)
    edits.push({
      start: doc.range.start,
      end: doc.range.start,
      text: '\\usepackage{booktabs}\n',
    });
  if (old)
    return [...edits, { start: old.range.start, end: sectionEnd(old), text }];
  const at = doc ? doc.range.end - '\\end{document}'.length : source.length;
  const before = source.slice(0, at);
  const gap = /\n\s*\n$|^$/.test(before) ? '' : '\n\n';
  return [...edits, { start: at, end: at, text: `${gap}${text}\n\n` }];
}

/** A tender's own number for a heading would be printed beside LaTeX's. */
const unnumbered = (heading: string) =>
  heading.replace(/^[A-Z]{0,3}\d+(\.\d+)*[.):]?\s+/, '');

/** The page and packages of a response; the template has them too. */
export const TENDER_PREAMBLE = String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[margin=2cm]{geometry}
\usepackage{graphicx}
\usepackage{booktabs}
`;

/** What follows the answers in a response. */
export const TENDER_END = String.raw`\section{Team}
[Who will do the work, and what each person brings.]

\subsection{[Name, role]}
[Qualifications, years of experience, and two or three similar projects with
their dates and clients.]

\section{Pricing schedule}
% The editor checks that a column of numbers adds up to its Total row.
\begin{center}
\begin{tabular}{lrrr}
\toprule
Item & Quantity & Rate & Price \\
\midrule
{}[Item] & 0 & 0.00 & 0.00 \\
{}[Item] & 0 & 0.00 & 0.00 \\
\midrule
Total & & & 0.00 \\
\bottomrule
\end{tabular}
\end{center}

[The currency, whether tax is included, how long the prices hold, and what
they assume.]

\section{Declarations}
[Copy the buyer's own words where there are any.]

\begin{itemize}
\item{} [Conflicts of interest: none, or what they are and how they are managed.]
\item{} [Insurance: the cover held for each kind, and when it ends.]
\item{} [Accuracy: the information in this response is true and complete.]
\end{itemize}

\noindent Signed: [Name, position and date]
`;

export function responseDocument(
  title: string,
  requirements: Requirement[]
): string {
  const groups = new Map<string, Requirement[]>();
  for (const r of requirements)
    groups.set(r.heading, [...(groups.get(r.heading) ?? []), r]);
  const answers = [...groups]
    .map(
      ([heading, group]) =>
        `\\section{${escapeText(unnumbered(heading)) || 'Requirements'}}\n\n${group.map(answer).join('\n\n')}`
    )
    .join('\n\n');
  return `${TENDER_PREAMBLE}
\\title{Response to ${escapeText(title)}}
\\author{[Company name]}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Executive summary}
[What you offer, why it suits the buyer, and what it costs.]

${answers}

${TENDER_END}
${HEADING}
${matrixTables(requirements)}

\\end{document}
`;
}

const answer = (r: Requirement) =>
  `\\subsection{Response to ${escapeText(r.id)}}
\\label{${labelOf(r.id)}}
% ${r.text}${r.limit ? `\n% limit: ${r.limit}` : ''}
[Your answer.]`;
