import type { SubmissionPack } from '../pack.ts';

/**
 * ACL Rolling Review, which reviews papers for ACL, EMNLP, NAACL, EACL and
 * AACL, read December 2026: its call for papers, and ACLPUB's formatting
 * page (acl-org.github.io/ACLPUB/formatting.html) for the layout.
 */
export const ACL: SubmissionPack = {
  id: 'acl',
  name: 'ACL Rolling Review',
  group: 'Conferences',
  url: 'https://aclrollingreview.org/cfp',
  read: 'December 2026',
  upload:
    'OpenReview takes the PDF. Compile this package with pdflatex, acl.sty and acl_natbib.bst, from the ACL’s page, and upload what it makes. Don’t upload the app’s own PDF: papers not in the official style are rejected without review.',
  style: {
    family: /^acl(20\d\d)?$/,
    package: 'acl',
    hides: 'review',
    shown: true,
  },
  abstract: {
    maxWords: 200,
    over: 'warning',
    why: 'ACL’s formatting page sets that limit.',
  },
  sections: [
    {
      name: 'Limitations',
      match: /^limitations\b/i,
      missing: 'error',
      why: 'Papers without it are rejected without review. It goes after the conclusion and before the references, has nothing new in it, and doesn’t count towards the page limit.',
      text: '[What the work can’t show, and what it assumes.]',
    },
    {
      name: 'Ethical considerations',
      match: /ethic/i,
      missing: 'info',
      why: 'It is optional, goes beside the limitations, and doesn’t count towards the page limit.',
      text: '[Who could be harmed by the work or its data, and what lessens that.]',
    },
  ],
  pages: {
    max: 8,
    free: /limitations|ethic|acknowledge?ments?/i,
    // Lower-case alphabets at 10pt: Times 119.4pt, cmr10 127.6pt.
    layout: {
      columns: 2,
      columnWidth: 7.7 / 2.54,
      textHeight: 24.7 / 2.54,
      fontSize: 11,
      leading: 13.6,
      fontWidth: 0.936,
    },
  },
  notes: [
    'A short paper has 4 pages, not 8. An accepted paper gets one more.',
    'You fill in the Responsible NLP checklist when you submit, and say there which AI tools you used. Careless answers can have the paper rejected.',
    'Appendices go after the references, in two columns. Reviewers don’t have to read them.',
  ],
  anonymous: true,
  coverLetter: false,
};
