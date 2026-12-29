import type { PageLayout, SectionRule, SubmissionPack } from '../pack.ts';

/**
 * Machine learning venues that take papers through OpenReview, reviewed
 * without names. Rules read December 2026, each on the page in `url`.
 */

/**
 * These styles set the text in Times. Lower-case alphabets at 10pt: 119.4pt
 * in Times-Roman (Adobe's AFM widths) and 127.6pt in cmr10.
 */
const TIMES = 0.936;

/**
 * neurips_2026.pdf, "General formatting instructions": text "5.5 inches (33
 * picas) wide and 9 inches (54 picas) long", "10 point type with a vertical
 * spacing (leading) of 11 points". ICLR's style was made from NeurIPS's and
 * uses the same text block; that was not checked in the 2027 file itself.
 */
const NEURIPS_PAGE: PageLayout = {
  columns: 1,
  columnWidth: 5.5,
  textHeight: 9,
  fontSize: 10,
  leading: 11,
  fontWidth: TIMES,
};

/**
 * ICML's example_paper.pdf (2025's, the last one read): two columns, 6.75in
 * wide and 9in high with 0.25in between them, 10 point on 11.
 */
const ICML_PAGE: PageLayout = {
  columns: 2,
  columnWidth: 3.25,
  textHeight: 9,
  fontSize: 10,
  leading: 11,
  fontWidth: TIMES,
};

const upload = (style: string, shown = false) =>
  `OpenReview takes the PDF. Compile this package with pdflatex and ${style}.sty, from the venue’s page, and upload what it makes. ${shown ? 'The preview only estimates that style' : 'This app can’t lay out that style'}, so don’t upload the app’s own PDF.`;

const aiStatement = (name: string): SectionRule => ({
  name,
  match:
    /\b(ai|llm|large language model)s?\b.*\b(use|usage|disclosure|statement)\b|\buse of (generative )?(ai|llm|large language model)s?\b/i,
  missing: 'error',
  why: 'Every submission must have one, before the references. It doesn’t count towards the page limit.',
  text: '[Say which AI tools were used and for what, or that none were.]',
});

/** Sections of these names are outside the page limit. */
const FREE =
  /acknowledge?ments?|impact statement|ethics|reproducibility|checklist|\b(ai|llm)s?\b.*\b(use|usage|disclosure|statement)\b/i;

const ABSTRACT = { over: 'warning', why: '' } as const;

export const ICML: SubmissionPack = {
  id: 'icml-2027',
  name: 'ICML 2027',
  group: 'Conferences',
  url: 'https://icml.cc/Conferences/2027/AuthorInstructions',
  read: 'December 2026',
  upload: upload('icml2027', true),
  style: {
    family: /^icml20\d\d$/,
    package: 'icml2027',
    reveals: ['accepted'],
    shown: true,
  },
  abstract: ABSTRACT,
  sections: [
    aiStatement('AI Disclosure Statement'),
    {
      name: 'Impact Statement',
      match: /impact statement|broader impact/i,
      missing: 'info',
      why: 'The accepted paper needs one, before the references.',
      text: '[Say what the work could lead to, good and bad.]',
    },
  ],
  pages: { max: 8, free: FREE, layout: ICML_PAGE },
  notes: [
    'An accepted paper gets a ninth page, and is set with \\usepackage[accepted]{icml2027}.',
  ],
  anonymous: true,
  coverLetter: false,
};

export const ICLR: SubmissionPack = {
  id: 'iclr-2027',
  name: 'ICLR 2027',
  group: 'Conferences',
  url: 'https://iclr.cc/Conferences/2027/AuthorGuidelines',
  read: 'December 2026',
  upload: upload('iclr2027_conference'),
  style: {
    family: /^iclr20\d\d_conference$/,
    package: 'iclr2027_conference',
    reveals: ['iclrfinalcopy'],
  },
  abstract: ABSTRACT,
  sections: [
    aiStatement('AI use statement'),
    {
      name: 'Reproducibility statement',
      match: /reproducibility/i,
      missing: 'info',
      why: 'ICLR strongly encourages a paragraph of it, before the references. It doesn’t count towards the page limit.',
      text: '[Say what someone would need to repeat the work, and where it is.]',
    },
  ],
  pages: { max: 9, free: FREE, layout: NEURIPS_PAGE },
  anonymous: true,
  coverLetter: false,
};

export const NEURIPS: SubmissionPack = {
  id: 'neurips-2026',
  name: 'NeurIPS 2026',
  group: 'Conferences',
  url: 'https://neurips.cc/Conferences/2026/MainTrackHandbook',
  read: 'December 2026',
  upload: upload('neurips_2026'),
  style: {
    family: /^neurips_20\d\d$/,
    package: 'neurips_2026',
    reveals: ['final', 'preprint'],
  },
  abstract: ABSTRACT,
  sections: [
    {
      name: 'NeurIPS Paper Checklist',
      match: /checklist/i,
      missing: 'error',
      why: 'Papers without it can be rejected. Copy it from the NeurIPS template, and put it after the references and appendices.',
    },
  ],
  pages: { max: 9, free: FREE, layout: NEURIPS_PAGE },
  anonymous: true,
  coverLetter: false,
};

/** TMLR sets no page limit: "Submissions may be any length". */
export const TMLR: SubmissionPack = {
  id: 'tmlr',
  name: 'TMLR',
  group: 'Journals',
  url: 'https://jmlr.org/tmlr/author-guide.html',
  read: 'December 2026',
  upload: upload('tmlr'),
  style: {
    family: /^tmlr$/,
    package: 'tmlr',
    reveals: ['accepted', 'preprint'],
  },
  abstract: ABSTRACT,
  sections: [
    {
      name: 'Broader Impact Statement',
      match: /broader impact|impact statement/i,
      missing: 'info',
      why: 'It is required if the work carries a significant risk of harm.',
      text: '[Say what the risks are, and what lessens them.]',
    },
  ],
  anonymous: true,
  coverLetter: false,
};
