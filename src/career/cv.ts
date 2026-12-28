/**
 * CVs, short bios and biosketch text (ADR 0062), from the author's profile
 * and their works. CVs are standard LaTeX that pdflatex compiles. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import { escapeUrl } from '../convert/escape.ts';
import { escapeProse } from '../convert/symbols.ts';
import { TEMPLATES } from '../templates/templates.ts';
import { linesOf } from './profile.ts';
import type { Profile } from './profile.ts';
import { current } from './submissions.ts';
import type { PaperRecord } from './submissions.ts';
import { KINDS } from './works.ts';
import type { Work } from './works.ts';

const BEGIN =
  '% BEGIN PUBLICATIONS (from your references: the app rewrites what is between these lines)';
const END = '% END PUBLICATIONS';

export interface CvInput {
  profile: Profile;
  /** Those to show. */
  works: Work[];
  /** From the Career view: accepted papers aren't in a .bib file yet. */
  papers: PaperRecord[];
}

const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Accepted, and not among the works yet. */
export const inPress = ({ works, papers }: CvInput): PaperRecord[] => {
  const known = new Set(works.map((w) => same(w.title)));
  return papers.filter(
    (p) => current(p).state === 'accepted' && !known.has(same(p.title))
  );
};

const list = (items: string[]) =>
  `\\begin{enumerate}\n${items.map((i) => `\\item ${i}`).join('\n')}\n\\end{enumerate}`;

/** The publications, by kind, between the lines that mark them. */
export function publications(input: CvInput): string {
  const accepted = inPress(input);
  const parts = [
    ...(accepted.length
      ? [
          `\\subsection*{In press}\n${list(
            accepted.map(
              (p) =>
                `${escapeProse(p.title)}. Accepted by \\emph{${escapeProse(current(p).venue)}}.`
            )
          )}`,
        ]
      : []),
    ...KINDS.flatMap((kind) => {
      const here = input.works.filter((w) => w.kind === kind);
      return here.length
        ? [`\\subsection*{${kind}}\n${list(here.map((w) => w.latex))}`]
        : [];
    }),
  ];
  return [BEGIN, parts.join('\n\n') || '[None yet.]', END].join('\n');
}

/** Bring the publications of an open CV up to date; null when it has none. */
export function updatePublications(
  source: string,
  input: CvInput
): TextEdit | null {
  const start = source.search(/^[ \t]*% BEGIN PUBLICATIONS/m);
  const end = source.indexOf(END, start);
  return start < 0 || end < 0
    ? null
    : { start, end: end + END.length, text: publications(input) };
}

const section = (title: string, text: string): string => {
  const lines = linesOf(text);
  if (!lines.length) return '';
  const items = lines.map(({ when, what }) => {
    const said = escapeProse(what);
    return `\\item ${when ? `${escapeProse(when)}: ${said}` : said}`;
  });
  return `\\section*{${title}}\n\\begin{itemize}\n${items.join('\n')}\n\\end{itemize}\n`;
};

/** A bracket after \item or \\ would be read as its option. */
const guard = (latex: string) =>
  latex.replace(/\\item \[/g, '\\item {}[').replace(/\\\\\s*\[/g, '\\\\{}[');

export function academicCv(input: CvInput): string {
  const p = input.profile;
  const contact = [
    [p.post, p.affiliation].filter(Boolean).map(escapeProse).join(', '),
    p.email && `\\texttt{${escapeProse(p.email)}}`,
    p.website && `\\url{${escapeUrl(p.website)}}`,
    p.orcid && `ORCID: \\url{https://orcid.org/${p.orcid}}`,
  ].filter(Boolean);
  return guard(
    [
      String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[margin=1in]{geometry}
\usepackage{url}

\begin{document}

\begin{center}`,
      [`{\\Large\\textbf{${escapeProse(p.name)}}}`, ...contact].join('\\\\\n'),
      '\\end{center}\n',
      p.interests &&
        `\\section*{Research interests}\n${escapeProse(statement(p.interests))}\n`,
      section('Positions', p.positions),
      section('Education', p.education),
      `\\section*{Publications}\n${publications(input)}\n`,
      section('Funding', p.funding),
      section('Awards and honours', p.awards),
      section('Teaching and supervision', p.teaching),
      section('Service', p.service),
      '\\end{document}\n',
    ]
      .filter(Boolean)
      .join('\n')
  );
}

const statement = (s: string) =>
  `${s.charAt(0).toUpperCase()}${s.slice(1).replace(/[.\s]+$/, '')}.`;

const and = (items: string[]) =>
  items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** A bio in the third person: one sentence, and a paragraph. */
export function shortBios({ profile: p, works }: CvInput): {
  line: string;
  paragraph: string;
} {
  const interests = p.interests.trim().replace(/[.\s]+$/, '');
  // "Senior lecturer", but not "Smith Professor of Law".
  const title = /^[A-Z][a-z]+( [a-z]+)*$/.test(p.post.trim())
    ? p.post.trim().toLowerCase()
    : p.post;
  const post = [title, p.affiliation].map((s) => s.trim()).filter(Boolean);
  const is = post.length ? ` is ${article(post[0])}${post.join(' at ')}` : '';
  const on = interests ? `${is ? ', working' : ' works'} on ${interests}` : '';
  const line = `${p.name}${is}${on}.`;
  const recent = works.filter((w) => w.kind !== 'Theses').slice(0, 2);
  const [degree] = linesOf(p.education);
  const [award] = linesOf(p.awards);
  const last = p.name.trim().split(/\s+/).at(-1) ?? '';
  return {
    line,
    paragraph: [
      line,
      recent.length &&
        `${last}’s recent work includes ${and(
          recent.map((w) => `“${w.title}”${w.venue ? ` (${w.venue})` : ''}`)
        )}.`,
      degree && `Education: ${degree.what}.`,
      award &&
        `Awards include ${award.what}${award.when ? ` (${award.when})` : ''}.`,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** "a " or "an " before a post, but not before a title such as Professor of. */
function article(post: string): string {
  return /^(an?|the)\s/i.test(post)
    ? ''
    : /^[aeiou]/i.test(post)
      ? 'an '
      : 'a ';
}

/**
 * The US agencies' common form, which both NIH (NOT-OD-26-018, from January
 * 2026) and NSF use: https://www.nsf.gov/policies/nspm-33/common-form-biosketch
 * It is filled in and certified in SciENcv, so this is text to paste there.
 */
export function biosketch(agency: 'nih' | 'nsf', input: CvInput): string {
  const p = input.profile;
  const lines = (text: string, what: string) =>
    linesOf(text).length
      ? `\\begin{itemize}\n${linesOf(text)
          .map(
            ({ when, what: said }) =>
              `\\item ${escapeProse([said, when].filter(Boolean).join(', '))}`
          )
          .join('\n')}\n\\end{itemize}`
      : `[${what}]`;
  const parts = [
    '% Type or paste each part into SciENcv, which makes the PDF that is accepted.',
    `\\section*{Identifying Information}
\\begin{itemize}
\\item Name: ${escapeProse(p.name)}
\\item ORCID iD: ${escapeProse(p.orcid || '[your iD]')}
\\item Position title: ${escapeProse(p.post || '[your position]')}
\\item Organization and location: ${escapeProse(p.affiliation || '[name, city, state, country]')}
\\end{itemize}`,
    `\\section*{Professional Preparation}
% Newest first by start date: organization, location, degree, start and end, field.
${lines(p.education, 'Your degrees and training.')}`,
    `\\section*{Appointments and Positions}
% Newest first. Include every outside appointment of the last three years.
${lines(p.positions, 'Your positions.')}`,
    `\\section*{Products}
% Choose up to five most closely related to the project, and up to five others.
${
  input.works.length
    ? list(input.works.map((w) => w.latex))
    : '[Your products.]'
}`,
  ].join('\n\n');
  if (agency === 'nsf')
    return guard(String.raw`\documentclass[11pt,letterpaper]{article}
\usepackage[margin=1in]{geometry}
\usepackage{url}

\begin{document}
${parts}

\end{document}
`);
  // NIH's supplement: its own template, whose limits the submission check knows.
  const { source } = TEMPLATES.find((t) => t.id === 'nih-biosketch')!;
  const awards = lines(p.awards, '');
  return guard(
    (linesOf(p.awards).length
      ? source.replace(
          /(\\section\*\{Honors\}\n)[\s\S]*?\\end\{itemize\}/,
          (_, head: string) => `${head}% At most 15.\n${awards}`
        )
      : source
    )
      .replace(
        '\\usepackage{amsmath}',
        '\\usepackage{amsmath}\n\\usepackage{url}'
      )
      .replace(
        '\\section*{Personal Statement}',
        () => `${parts}\n\n\\section*{Personal Statement}`
      )
  );
}
