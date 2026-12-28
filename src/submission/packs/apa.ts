import type { SubmissionPack } from '../pack.ts';

/**
 * The American Psychological Association's journals, read December 2026:
 * the general manuscript preparation guidelines, Emotion's submission page
 * for what the journals share, and the policy on generative AI.
 */
export const APA: SubmissionPack = {
  id: 'apa',
  name: 'APA journals',
  group: 'Journals',
  url: 'https://www.apa.org/pubs/journals/resources/general-manuscript-preparation-guidelines',
  read: 'December 2026',
  upload:
    'The LaTeX source in a zip, with a PDF of it. Each journal has its own submission page: check yours takes LaTeX.',
  class: {
    name: 'apa7',
    severity: 'warning',
    message:
      'The document isn’t in apa7, which sets APA Style’s double-spaced manuscript. Templates and formats, in the Explorer, can switch it.',
  },
  abstract: {
    maxWords: 250,
    over: 'error',
    why: 'APA asks for at most 250 words, on a page of its own.',
  },
  keywords: { max: 5 },
  sections: [
    {
      name: 'Transparency and Openness',
      match: /^transparency and openness\b/i,
      missing: 'warning',
      why: 'Empirical papers have it in the Method section: which openness guidelines you followed, and whether the data, code and materials are available, and where.',
      text: '\\subsection{Transparency and Openness}\n[How the sample size was decided, what was left out, and where the data, code and materials are.]',
    },
  ],
  notes: [
    'If you used generative AI, say so in the Method section, or wherever it is most relevant, and cite the tool. It can’t be an author.',
    'Review without names is optional at many of the journals. The class’s mask option leaves the names and the author note out; take out grant numbers and the ethics board’s institution yourself.',
    'Each reference must be cited in the text, and each citation must be in the list.',
    'Lines in figures are at least 0.5 point. Color line art and halftones need 300 dpi.',
    'Articles usually run 10 to 40 double-spaced pages, tables and figures included. The journal’s own page has its limit.',
  ],
  coverLetter: true,
};
