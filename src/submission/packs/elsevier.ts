import type { SubmissionPack } from '../pack.ts';

/**
 * What Elsevier's guides for authors have in common, read December 2026 in
 * two of them (Geothermics and Cell Calcium). Journals differ: Geothermics
 * takes an abstract of 100 words, and Cell Calcium states no limit, so 250
 * is only the point where the report says to look. The title of the AI
 * declaration is from Elsevier's policy page:
 * https://www.elsevier.com/about/policies-and-standards/generative-ai-policies-for-journals
 */
export const ELSEVIER: SubmissionPack = {
  id: 'elsevier',
  name: 'Elsevier',
  group: 'Journals',
  url: 'https://www.elsevier.com/journals/geothermics/0375-6505/guide-for-authors',
  read: 'December 2026',
  upload:
    'Upload the .tex, .bbl and figures from this package, with the highlights and cover letter as files of their own. Limits differ between journals, so read your journal’s own guide for authors too.',
  class: {
    name: 'elsarticle',
    severity: 'info',
    message:
      'The document isn’t in elsarticle, Elsevier’s own class. Journals that take any format for a first submission don’t mind.',
  },
  abstract: {
    maxWords: 250,
    over: 'warning',
    why: 'Many Elsevier journals set a limit between 100 and 250.',
  },
  keywords: { max: 6 },
  highlights: { min: 3, max: 5, maxCharacters: 85 },
  sections: [
    {
      name: 'Declaration of competing interest',
      match:
        /(competing|conflicts? of|declarations? of) (financial )?interests?/i,
      missing: 'error',
      why: 'It is required even when there is nothing to declare.',
      text: 'The authors declare that they have no known competing financial interests or personal relationships that could have appeared to influence the work reported in this paper. [Check that this is true.]',
    },
    {
      name: 'CRediT authorship contribution statement',
      match: /\bcredit\b|author(ship)? contributions?/i,
      missing: 'warning',
      why: 'Say what each author did, using the CRediT roles.',
      text: '[Name]: Conceptualization, Methodology, Writing -- original draft. [Name]: Supervision, Writing -- review \\& editing.',
    },
    {
      name: 'Data availability',
      match: /data (and code )?availability|availability of data/i,
      missing: 'warning',
      why: 'Say where the data are, or why they can’t be shared.',
      text: '[Say where the data can be found, or why they cannot be shared.]',
    },
    {
      name: 'Funding',
      match: /\bfunding\b|financial support|acknowledge?ments?/i,
      missing: 'warning',
      why: 'Name who paid for the research, or say that nobody did.',
      text: 'This research did not receive any specific grant from funding agencies in the public, commercial, or not-for-profit sectors. [Check that this is true.]',
    },
    {
      name: 'Declaration of generative AI and AI-assisted technologies in the manuscript preparation process',
      match: /generative ai|ai-assisted|use of ai\b/i,
      missing: 'info',
      why: 'It is needed if AI tools did more than correct spelling and grammar. The Versions view (AI use) can write it from this document’s record.',
    },
  ],
  figures: { minDpi: 300 },
  coverLetter: true,
};
