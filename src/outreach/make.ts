/**
 * The visual abstract as a page and the talk as slides (ADR 0062), both
 * standard LaTeX. Pure.
 */
import { escapeProse } from '../convert/symbols.ts';
import { escapeUrl } from '../convert/escape.ts';

const LABELS = ['TITLE', 'QUESTION', 'METHOD', 'FINDING', 'TAKEAWAY'] as const;
type Label = (typeof LABELS)[number];

/** The labelled lines of a visual abstract; '' for a missing one. */
export function visualParts(text: string): Record<Label, string> {
  const parts = Object.fromEntries(LABELS.map((l) => [l, ''])) as Record<
    Label,
    string
  >;
  for (const line of text.split('\n')) {
    const m = /^\W*([A-Z]+)\W*:[\s*]*(.+)$/.exec(line);
    const label = LABELS.find((l) => l === m?.[1]);
    if (label) parts[label] = m![2].trim();
  }
  return parts;
}

/** One page, for the app's preview and PDF. */
export function visualAbstract(
  text: string,
  paper: {
    authors: string[];
    link: string;
    /** The \includegraphics name of a figure of the paper, or ''. */
    figure: string;
  }
): string {
  const p = visualParts(text);
  const column = (s: string) => escapeProse(s || '[...]');
  return String.raw`\documentclass[12pt,a4paper]{article}
\usepackage[margin=0.8in]{geometry}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{url}
\pagestyle{empty}

\begin{document}

\begin{center}
{\LARGE\textbf{${column(p.TITLE)}}}\\[8pt]
${paper.authors.map(escapeProse).join(', ')}
\end{center}

\begin{center}
\begin{tabular}{p{0.28\textwidth}p{0.28\textwidth}p{0.28\textwidth}}
\toprule
\textbf{The question} & \textbf{What we did} & \textbf{What we found}\\
\midrule
${column(p.QUESTION)} & ${column(p.METHOD)} & ${column(p.FINDING)}\\
\bottomrule
\end{tabular}
\end{center}

${
  paper.figure
    ? `\\begin{center}\n\\includegraphics[width=0.75\\linewidth]{${paper.figure}}\n\\end{center}`
    : '% Put the figure that shows the finding here:\n% \\includegraphics[width=0.75\\linewidth]{name}'
}

\begin{center}
{\Large ${column(p.TAKEAWAY)}}${paper.link ? `\\\\\n\\url{${escapeUrl(paper.link)}}` : ''}
\end{center}

\end{document}
`;
}

export interface Slide {
  title: string;
  points: string[];
  notes: string;
}

export function slidesOf(text: string): Slide[] {
  const slides: Slide[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const title = /^#+\s*(.+)$/.exec(line);
    if (title) slides.push({ title: title[1], points: [], notes: '' });
    const last = slides.at(-1);
    if (!line || title || !last) continue;
    const point = /^[-*•]\s*(.+)$/.exec(line);
    const notes = /^notes?:\s*(.*)$/i.exec(line);
    if (point) last.points.push(point[1]);
    else last.notes = `${last.notes} ${notes ? notes[1] : line}`.trim();
  }
  return slides;
}

/** Slides for Beamer: pdflatex sets them; the app's preview doesn't. */
export function beamer(
  text: string,
  paper: { title: string; authors: string[] }
): string {
  const frames = slidesOf(text).map(({ title, points, notes }) =>
    [
      `\\begin{frame}{${escapeProse(title)}}`,
      ...(points.length
        ? [
            '\\begin{itemize}',
            // A bracket right after \item would be its label.
            ...points.map((p) => `\\item{} ${escapeProse(p)}`),
            '\\end{itemize}',
          ]
        : []),
      ...(notes ? [`\\note{${escapeProse(notes)}}`] : []),
      '\\end{frame}',
    ].join('\n')
  );
  return String.raw`\documentclass{beamer}
% Speaker notes are hidden; this shows them on pages of their own:
% \setbeameroption{show notes}
\title{${escapeProse(paper.title)}}
\author{${paper.authors.map(escapeProse).join(' \\and ')}}
\date{}

\begin{document}

\begin{frame}
\titlepage
\end{frame}

${frames.join('\n\n')}

\end{document}
`;
}
