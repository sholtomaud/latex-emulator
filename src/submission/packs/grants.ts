import type { FormatRule, SectionRule, SubmissionPack } from '../pack.ts';

/**
 * Funders' rules (ADR 0049), read December 2026. A proposal is one document
 * here, each part starting a page; funders take the parts as separate PDFs,
 * so the page limits are the parts' own. A call can change any of this.
 */

const READ = 'December 2026';

const PARTS =
  'Each part is uploaded as its own PDF: in the print dialog, choose the pages of one part at a time.';

/**
 * https://grants.nih.gov/grants-process/write-application/how-to-apply-application-guide/format-attachments
 * "11 points or larger"; "no more than six lines per vertical inch"; at
 * least half an inch on every side; letter paper or smaller. Its 15
 * characters to the inch needs no check: cmr10 at 10.95pt sets about 13.
 */
const NIH_FORMAT: FormatRule = {
  minFont: 11,
  margins: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
  paper: 'letterpaper',
  maxLinesPerInch: 6,
  noPageNumbers: 'NIH adds page numbers, headers and footers itself.',
  why: 'NIH can withdraw an application whose attachments break its format rules.',
};
const NIH_LINKS =
  'NIH allows links only where the notice of funding opportunity asks for them.';

/**
 * Page limits: https://grants.nih.gov/grants/forms_page_limits.htm
 * (Research Strategy: R01 12 pages, R03 and R21 6).
 */
const nih = (id: string, name: string, pages: number): SubmissionPack => ({
  id,
  name,
  group: 'Grants',
  url: 'https://grants.nih.gov/grants/forms_page_limits.htm',
  read: READ,
  upload: `${PARTS} The notice of funding opportunity can set other limits, and it wins over these.`,
  sections: [
    {
      name: 'Project Summary',
      match: /^project summary\b|^abstract$/i,
      missing: 'warning',
      why: 'It is an attachment of its own, at most 30 lines.',
      text: '[The aims, the methods, and why the work matters to health.]',
      maxLines: 30,
      noLinks: NIH_LINKS,
    },
    {
      name: 'Project Narrative',
      match: /^project narrative$/i,
      missing: 'warning',
      why: 'It says in at most three sentences why the work matters to public health.',
      text: '[Why the work matters to public health.]',
      maxSentences: 3,
      noLinks: NIH_LINKS,
    },
    {
      name: 'Specific Aims',
      match: /^specific aims$/i,
      missing: 'error',
      why: 'It is an attachment of its own, at most a page.',
      text: '[The goals, and what is expected of each.]',
      maxPages: 1,
      noLinks: NIH_LINKS,
    },
    {
      name: 'Research Strategy',
      match: /^research strategy$/i,
      missing: 'error',
      why: `It is the proposal itself, at most ${pages} pages.`,
      text: '[Significance, Innovation and Approach.]',
      maxPages: pages,
      noLinks: NIH_LINKS,
    },
    ...['Significance', 'Innovation', 'Approach'].map((part): SectionRule => ({
      name: part,
      match: new RegExp(`\\b${part}\\b`, 'i'),
      within: /^research strategy$/i,
      missing: 'warning',
      why: 'NIH asks for the strategy under these headings, in this order.',
      text: `[${part}.]`,
    })),
    {
      name: 'Budget Justification',
      match: /^budget justification$/i,
      missing: 'info',
      why: 'A detailed budget needs one. It has no page limit.',
    },
  ],
  format: NIH_FORMAT,
  budget: /^budget justification$/i,
  notes: [
    'The biographical sketch is made in SciENcv, not uploaded as a PDF of your own. The “NIH biosketch text” template drafts what you type there.',
  ],
  coverLetter: false,
});

export const NIH_R01 = nih('nih-r01', 'NIH R01', 12);
export const NIH_R21 = nih('nih-r21', 'NIH R21 or R03', 6);

/**
 * The parts of the NIH Biographical Sketch Supplement with character limits.
 * "The Personal Statement is limited to 3,500 characters"; "Each
 * Contribution to Science is limited to 2,000 characters", five of them; at
 * most 15 honors.
 */
export const NIH_BIOSKETCH: SubmissionPack = {
  id: 'nih-biosketch',
  name: 'NIH biosketch text',
  group: 'Grants',
  url: 'https://grants.nih.gov/sites/default/files/NIH%20Biographical%20Sketch%20Supplement_FINAL.pdf',
  read: READ,
  upload:
    'Type or paste each part into SciENcv, which makes the PDF that NIH accepts. Don’t upload one made here.',
  sections: [
    {
      name: 'Personal Statement',
      match: /^personal statement$/i,
      missing: 'error',
      why: 'It says why you are suited to the role you have in the project.',
      text: '[Why you are suited to your role in this project.]',
      maxCharacters: 3500,
    },
    {
      name: 'Honors',
      match: /^honou?rs$/i,
      missing: 'info',
      why: 'List up to 15.',
    },
    {
      name: 'Contributions to Science',
      match: /^contributions? to science$/i,
      missing: 'warning',
      why: 'Describe up to five, each a \\subsection with “% limit: 2000 characters” under its heading.',
    },
  ],
  coverLetter: false,
};

/** Computer Modern "at a font size of 11 points or larger" is named in it. */
export const NSF: SubmissionPack = {
  id: 'nsf',
  name: 'NSF research proposal',
  group: 'Grants',
  url: 'https://www.nsf.gov/policies/pappg/24-1/ch-2-proposal-preparation',
  read: READ,
  upload: `${PARTS} The program solicitation can set other limits, and it wins over these.`,
  sections: [
    {
      name: 'Project Summary',
      match: /^project summary$/i,
      missing: 'error',
      why: 'It is at most a page, with an overview and statements on intellectual merit and broader impacts.',
      text: '[Overview, Intellectual Merit and Broader Impacts.]',
      maxPages: 1,
    },
    ...['Overview', 'Intellectual Merit', 'Broader Impacts'].map(
      (part): SectionRule => ({
        name: part,
        match: new RegExp(`^(statement on )?${part}$`, 'i'),
        within: /^project summary$/i,
        missing: 'error',
        why: 'NSF returns proposals whose summary lacks one of its three parts.',
        text: `[${part}.]`,
      })
    ),
    {
      name: 'Project Description',
      match: /^project description$/i,
      missing: 'error',
      why: 'It is the proposal itself, at most 15 pages.',
      text: '[What will be done, and why.]',
      maxPages: 15,
      noLinks: 'NSF doesn’t allow them in the Project Description.',
    },
    {
      name: 'Broader Impacts',
      match: /^broader impacts\b/i,
      within: /^project description$/i,
      missing: 'error',
      why: 'NSF asks for it as a section of its own.',
      text: '[Who benefits from the work, and how.]',
    },
    {
      name: 'Results from Prior NSF Support',
      match: /prior (nsf )?support/i,
      within: /^project description$/i,
      missing: 'info',
      why: 'It is needed if an investigator had NSF support that ended in the last five years, or has it now.',
      text: '[Award number, amount and dates; the title; what came of it.]',
      maxPages: 5,
    },
    {
      name: 'Budget Justification',
      match: /^budget justification$/i,
      missing: 'warning',
      why: 'It is at most five pages.',
      text: '[What each cost is for.]',
      maxPages: 5,
    },
    // These three limits are from a university's checklist for the same guide
    // (https://research.ufl.edu/wp-content/uploads/NSF-Checklist.pdf).
    {
      name: 'Data Management and Sharing Plan',
      match: /^data management\b/i,
      missing: 'error',
      why: 'Every proposal needs one, at most two pages, even to say that there will be no data.',
      text: '[What data there will be, how they are kept, and who can use them.]',
      maxPages: 2,
    },
    {
      name: 'Mentoring Plan',
      match: /^mentoring plan$/i,
      missing: 'info',
      why: 'It is needed if the budget pays postdocs or graduate students, and is at most a page.',
      text: '[How the postdocs and graduate students will be mentored.]',
      maxPages: 1,
    },
    {
      name: 'Synergistic Activities',
      match: /^synergistic activities$/i,
      missing: 'info',
      why: 'Each senior person uploads their own, at most a page with up to five examples.',
      maxPages: 1,
    },
    {
      name: 'Facilities, Equipment and Other Resources',
      match: /^facilities\b/i,
      missing: 'warning',
      why: 'Describe what there is, without sums of money.',
      text: '[What the project can use, and how.]',
    },
  ],
  format: {
    minFont: 11,
    margins: { top: 1, right: 1, bottom: 1, left: 1 },
    maxLinesPerInch: 6,
    why: 'NSF can return a proposal without review for this.',
  },
  budget: /^budget justification$/i,
  notes: [
    'NSF takes biographical sketches only as SciENcv makes them, with up to five products related to the project and five others.',
  ],
  coverLetter: false,
};

/**
 * Information for Applicants to the Starting and Consolidator Grant 2027
 * Calls, version 11.0 (22 July 2026): A4, "at least 11", single spacing,
 * margins 2cm at the sides and 1.5cm at the foot. The references and the
 * funding ID aren't counted.
 */
const ERC_URL =
  'https://projektservice-mathematik.univie.ac.at/fileadmin/user_upload/p_projektservice_mathematik/PDFs/EU/ERC/2027/information-for-applicants_he-erc-stg-cog_en.pdf';
const CM = 1 / 2.54;
const ERC_FORMAT: FormatRule = {
  minFont: 11,
  margins: { right: 2 * CM, bottom: 1.5 * CM, left: 2 * CM },
  paper: 'a4paper',
  why: 'The ERC sets the same page for everyone.',
};
const ERC_HEADER =
  'Every page needs a header with your last name, the acronym and “Part B1” or “Part B2”. This app can’t print one: uncomment the fancyhdr lines in the template and compile with pdflatex.';

export const ERC_B1: SubmissionPack = {
  id: 'erc-2027-b1',
  name: 'ERC 2027 Starting or Consolidator, Part B1',
  group: 'Grants',
  url: ERC_URL,
  read: READ,
  upload: 'Part B1 is one PDF. Part B2 is another, with its own template.',
  sections: [
    {
      name: 'Part I of the Scientific Proposal',
      match: /^part i\b|extended synopsis/i,
      missing: 'error',
      why: 'It is at most five pages, without the references, and all that the panel reads in step 1.',
      text: '[The state of the art, the question, the objectives and the approach.]',
      maxPages: 5,
    },
    {
      name: 'Curriculum Vitae and Track Record',
      match: /curriculum vitae|\bcv\b|track record/i,
      missing: 'error',
      why: 'It is one text of at most four pages.',
      text: '[Positions, achievements, and up to ten research outputs.]',
      maxPages: 4,
    },
  ],
  format: ERC_FORMAT,
  notes: [ERC_HEADER],
  coverLetter: false,
};

export const ERC_B2: SubmissionPack = {
  id: 'erc-2027-b2',
  name: 'ERC 2027 Starting or Consolidator, Part B2',
  group: 'Grants',
  url: ERC_URL,
  read: READ,
  upload:
    'Part B2 is one PDF. The resources are typed into the submission form, in at most 8,000 characters with spaces.',
  sections: [
    {
      name: 'Part II of the Scientific Proposal',
      match: /^part ii\b/i,
      missing: 'error',
      why: 'It is at most seven pages, without the references.',
      text: '[The methods, the work plan, and the risks with what lessens them.]',
      maxPages: 7,
    },
    {
      name: 'Funding ID',
      match: /^funding id\b/i,
      missing: 'error',
      why: 'List your grants, current and applied for. It isn’t counted in the pages.',
      text: '[Your current grants, and those you have applied for.]',
    },
  ],
  format: ERC_FORMAT,
  notes: [ERC_HEADER],
  coverLetter: false,
};

/**
 * The core sections of the UKRI Funding Service. Each opportunity sets its
 * own word limits: 750 words of Vision in ESRC's Explore awards, 2,000 in
 * a NERC large grant (both read December 2026).
 */
const ukri = (
  name: string,
  match: RegExp,
  why: string,
  missing: SectionRule['missing'] = 'error'
): SectionRule => ({
  name,
  match,
  missing,
  why,
  text: `[${why}]`,
  ownLimit: true,
});

export const UKRI: SubmissionPack = {
  id: 'ukri',
  name: 'UKRI research grant',
  group: 'Grants',
  url: 'https://www.ukri.org/opportunity/esrc-applicant-led-explore-awards/',
  read: READ,
  upload:
    'Paste each section into its box in the UKRI Funding Service. The opportunity’s page says how many words each can have.',
  sections: [
    ukri('Summary', /^summary$/i, 'Say what the work is, in plain English.'),
    ukri('Vision', /^vision$/i, 'Say what you hope to achieve.'),
    ukri('Approach', /^approach$/i, 'Say how you will deliver it.'),
    ukri(
      'Applicant and team capability to deliver',
      /capability to deliver|\br4ri\b/i,
      'Say why you are the right team, in the four modules of the Résumé for Research and Innovation.'
    ),
    ukri(
      'Resources and cost justification',
      /resources and cost/i,
      'Say what you need, and why it is worth the cost.'
    ),
    ukri(
      'Ethics and responsible research and innovation',
      /\bethic(s|al)\b|\brri\b/i,
      'Say what the ethical questions are, and how you will handle them.'
    ),
    ukri(
      'Data management and sharing',
      /^data management\b/i,
      'Say how the data are kept and shared.',
      'info'
    ),
  ],
  budget: /resources and cost/i,
  coverLetter: false,
};

/**
 * Discovery Projects 2027: C1 of at most seven A4 pages, D2 of three and D3
 * of two. The headings are from the ARC's Instructions to Applicants. The
 * references are one of C1's headings, so they count here. The ARC sets no
 * type size or margins, only that the PDF is readable.
 */
export const ARC: SubmissionPack = {
  id: 'arc-dp27',
  name: 'ARC Discovery Projects 2027',
  group: 'Grants',
  url: 'https://sites.research.unimelb.edu.au/__data/assets/pdf_file/0011/5499479/DP27-RIC-Applicant-Guide-v2.pdf',
  read: READ,
  upload: `${PARTS} The rest of the application is typed into RMS, which also builds the ROPE section on each investigator.`,
  sections: [
    {
      name: 'Project Description',
      match: /^project description$/i,
      missing: 'error',
      why: 'It is part C1, at most seven A4 pages.',
      text: '[The project, under the ARC’s headings.]',
      maxPages: 7,
      references: true,
    },
    ...(
      [
        ['Project Quality and Innovation', /quality and innovation/i],
        ['Benefit', /^benefits?$/i],
        ['Communication of Results', /communication of results/i],
      ] as const
    ).map(([name, match]): SectionRule => ({
      name,
      match,
      within: /^project description$/i,
      missing: 'error',
      why: 'The ARC gives the headings and their order.',
      text: `[${name}.]`,
    })),
    {
      name: 'Budget Justification',
      match: /^budget justification$/i,
      missing: 'error',
      why: 'It is part D2, at most three A4 pages, with the headings of the budget table.',
      text: '[What each cost is for.]',
      maxPages: 3,
    },
    {
      name: 'Non-ARC Contributions',
      match: /non-arc contributions?/i,
      missing: 'warning',
      why: 'It is part D3, at most two A4 pages.',
      text: '[What each participant and organisation will contribute.]',
      maxPages: 2,
    },
  ],
  format: {
    paper: 'a4paper',
    noPageNumbers: 'RMS adds page numbers of its own.',
    why: '',
  },
  budget: /^budget justification$/i,
  coverLetter: false,
};
