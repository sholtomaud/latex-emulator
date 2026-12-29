import type { SubmissionPack } from '../pack.ts';

/**
 * The American Physical Society's Physical Review journals, read December
 * 2026: the length guide (journals.aps.org/authors/length-guide), Style
 * Basics, the guidelines for data availability statements, and the editorial
 * policies on AI. A Letter's length is counted in words, with so many for
 * each figure, table and equation, so it isn't measured in pages here.
 */
export const APS: SubmissionPack = {
  id: 'aps',
  name: 'Physical Review (APS)',
  group: 'Journals',
  url: 'https://journals.aps.org/authors/style-basics',
  read: 'December 2026',
  upload:
    'A PDF is enough for review. APS prefers the LaTeX source and the figures with it.',
  class: {
    name: 'revtex4-2',
    severity: 'warning',
    message:
      'The document isn’t in revtex4-2, APS’s class. Templates and formats, in the Explorer, can switch it.',
  },
  abstract: {
    maxWords: 500,
    over: 'warning',
    why: 'APS asks for one paragraph, about 5% of the article and under 500 words, without displayed equations or tables.',
  },
  sections: [
    {
      name: 'Acknowledgments',
      env: 'acknowledgments',
      match: /^acknowledge?ments?\b/i,
      missing: 'info',
      why: 'It is where people are thanked, then the funder, and where APS’s policy lets AI writing tools be named: they can’t be authors.',
      text: '\\begin{acknowledgments}\n[Who helped, and who paid.]\n\\end{acknowledgments}',
    },
  ],
  notes: [
    'A Physical Review Letter is at most 3750 words, and a Letter in Physical Review A to E 4500. The title, authors, abstract, acknowledgments and references don’t count.',
    'Physical Review Letters also wants a paragraph of 100 words that says why the paper belongs there.',
    'Figures, tables and equations count as words: a figure in one column 150 divided by its width over its height, plus 20; a table 13, plus 6.5 for each line; an equation 16 for each row.',
    'Every article needs a data availability statement. You give it in the submission form, and it is printed with the article.',
    'In figures, make the smallest letters at least 2 mm tall at the size they are printed: 8.5 cm wide in one column.',
  ],
  coverLetter: true,
};
