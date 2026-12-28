/**
 * The response-to-reviewers letter (ADR 0044): standard LaTeX that the app
 * prints like any other document and pdflatex compiles. Pure.
 */
import { escapeProse } from '../convert/symbols.ts';
import { findPassage, proseLatex } from './passages.ts';
import type { Passage } from './passages.ts';
import type { Point } from './revision.ts';

export interface LetterInput {
  /** The manuscript's title. */
  title: string;
  points: Point[];
  passages: Passage[];
  date: Date;
}

/** Paragraphs of text as LaTeX. */
const prose = (s: string) =>
  s
    .split(/\n\s*\n/)
    .map((p) => proseLatex(p.replace(/\s+/g, ' ').trim()))
    .filter(Boolean)
    .join('\n\n');

const quote = (latex: string) => `\\begin{quote}\n${latex}\n\\end{quote}`;

const SAID = {
  added: 'Added',
  deleted: 'Deleted',
  changed: 'Now reads',
} as const;

function change(p: Passage): string {
  const where = p.where ? ` in ${escapeProse(p.where)}` : '';
  return `\\textit{${SAID[p.kind]}${where}:}\n${quote(p.latex)}`;
}

/** Points whose linked change is no longer among the passages. */
export const brokenLinks = (point: Point, passages: Passage[]): number =>
  point.changes.filter((c) => !findPassage(passages, c)).length;

export function responseLetter({
  title,
  points,
  passages,
  date,
}: LetterInput): string {
  const reviewers = [...new Set(points.map((p) => p.reviewer))];
  const body = reviewers.flatMap((reviewer) => [
    `\\section*{${escapeProse(reviewer)}}`,
    ...points
      .filter((p) => p.reviewer === reviewer)
      .flatMap((p, i) => [
        `\\subsection*{Comment ${i + 1}}`,
        quote(prose(p.text)),
        '\\noindent\\textbf{Response.}',
        p.reply.trim() ? prose(p.reply) : '[No reply written yet.]',
        '',
        ...p.changes.flatMap((c) => {
          const found = findPassage(passages, c);
          return found ? [change(found), ''] : [];
        }),
      ]),
  ]);
  const math = /\$/.test(body.join('').replaceAll('\\$', ''));
  const day = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return [
    '\\documentclass[11pt,a4paper]{article}',
    ...(math ? ['\\usepackage{amsmath,amssymb}'] : []),
    '\\title{Response to reviewers}',
    `\\author{${escapeProse(title)}}`,
    `\\date{${day}}`,
    '\\begin{document}',
    '\\maketitle',
    'We thank the reviewers for their comments. Each is given below, followed by our response and the text that changed.',
    '',
    ...body,
    '\\end{document}',
    '',
  ].join('\n');
}
