import type { SubmissionPack } from '../pack.ts';

/**
 * Springer's Lecture Notes in Computer Science and its sister series, read
 * December 2026: the template (samplepaper.tex, "The abstract should briefly
 * summarize the contents of the paper in 150–250 words", and its
 * declaration of competing interests) and the proceedings guidelines. The
 * number of pages is each conference's own.
 */
export const LNCS: SubmissionPack = {
  id: 'lncs',
  name: 'Springer LNCS',
  group: 'Conferences',
  url: 'https://www.springer.com/gp/computer-science/lncs/conference-proceedings-guidelines',
  read: 'December 2026',
  upload:
    'Conferences take the PDF for review, and Springer the .tex, .bbl and figures of the accepted paper, with a signed licence form.',
  class: {
    name: 'llncs',
    severity: 'warning',
    message:
      'The document isn’t in llncs, the class of Springer’s proceedings. Templates and formats, in the Explorer, can switch it.',
  },
  abstract: {
    maxWords: 250,
    over: 'warning',
    why: 'The template asks for 150 to 250.',
  },
  keywords: {},
  sections: [
    {
      name: 'Disclosure of Interests',
      match: /(competing|conflicts? of|disclosure of) interests?/i,
      missing: 'warning',
      why: 'Springer asks for it in the published paper, even when there is nothing to declare.',
      text: 'The authors have no competing interests to declare that are relevant to the content of this article. [Check that this is true.]',
    },
  ],
  notes: [
    'Each conference sets its own page limit, and says whether the references count and whether reviewers see the authors’ names. Read its call for papers.',
  ],
  coverLetter: false,
};
