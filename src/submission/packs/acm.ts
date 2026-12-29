import type { SubmissionPack } from '../pack.ts';

/**
 * ACM's journals and proceedings, read December 2026: "Submissions" for
 * authors, the policy on authorship (acm.org/publications/policies/
 * new-acm-policy-on-authorship; the newer wording is quoted at
 * 2027.sigcse-ts.acm.org/info/policies-ai), and what acmart.cls itself warns of (CCS concepts and keywords in
 * papers over two pages, the reference format, and each affiliation's
 * country). Each venue has its own length, and most conferences review
 * without names.
 */
export const ACM: SubmissionPack = {
  id: 'acm',
  name: 'ACM',
  group: 'Journals',
  url: 'https://www.acm.org/publications/authors/submissions',
  read: 'December 2026',
  upload:
    'Most journals and conferences review a PDF set with acmart’s manuscript option, in one column. ACM asks for the source of an accepted paper.',
  class: {
    name: 'acmart',
    severity: 'warning',
    message:
      'The document isn’t in acmart, ACM’s class. Templates and formats, in the Explorer, can switch it.',
  },
  keywords: {},
  sections: [
    {
      name: 'Acknowledgments',
      env: 'acks',
      match: /^acknowledge?ments?\b/i,
      missing: 'info',
      why: 'It is where the funder is thanked, and where ACM’s policy on authorship asks for text, figures or code made by AI to be disclosed.',
      text: '\\begin{acks}\n[Who helped, and who paid.]\n\\end{acks}',
    },
  ],
  notes: [
    'Read ACM’s policy on authorship before you say how AI was used. Its page asked for that in the acknowledgments, but SIGCSE 2027 quotes a newer one: AI used in the research goes in the methods, and help with writing need not be disclosed.',
    'Papers longer than two pages need CCS concepts: choose them at dl.acm.org/ccs, which writes the \\ccsdesc lines.',
    'Describe each figure with \\Description{…}, for readers who can’t see it.',
    'Each journal and conference sets its own length, and says whether reviewers see the authors’ names. acmart’s anonymous option hides them.',
  ],
  coverLetter: false,
};
