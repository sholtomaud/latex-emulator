import type { SubmissionPack } from '../pack.ts';

/**
 * IEEE's journals, read December 2026: the Author Center's "Structure your
 * article" (the abstract is "a single paragraph up to 250 words … without
 * abbreviations, footnotes, references, or mathematical equations", and 3 to
 * 5 keywords) and its submission policies, for AI. Each journal and
 * conference has its own page limits and charges.
 */
export const IEEE: SubmissionPack = {
  id: 'ieee',
  name: 'IEEE',
  group: 'Journals',
  url: 'https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/create-the-text-of-your-article/structure-your-article/',
  read: 'December 2026',
  upload:
    'Journals take the PDF for review, and the .tex, .bbl and figures of the accepted paper. Conferences take a PDF.',
  class: {
    name: 'IEEEtran',
    severity: 'warning',
    message:
      'The document isn’t in IEEEtran, IEEE’s class. Templates and formats, in the Explorer, can switch it.',
  },
  abstract: {
    maxWords: 250,
    over: 'warning',
    why: 'IEEE asks for one paragraph of up to 250.',
  },
  keywords: { max: 5 },
  sections: [
    {
      name: 'Acknowledgment',
      match: /^acknowledge?ments?\b/i,
      missing: 'info',
      why: 'It is where the funder is thanked, and where IEEE wants AI-written content disclosed: which system, in which sections, and how much.',
    },
  ],
  notes: [
    'The abstract can’t have abbreviations, footnotes, equations or citations: people read it without the paper.',
    'Each journal and conference sets its own page limit, and says whether reviewers see the authors’ names. Read its instructions.',
  ],
  coverLetter: true,
};
