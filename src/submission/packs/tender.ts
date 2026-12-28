import type { SubmissionPack } from '../pack.ts';

/**
 * A response to a tender (ADR 0072). The buyer's documents hold the rules,
 * so this asks only for the parts nearly every buyer wants. The length
 * limits are the ones written under the headings (limits.ts), and what must
 * be answered is in the compliance matrix (src/tender/).
 */
export const TENDER: SubmissionPack = {
  id: 'tender',
  name: 'Tender response',
  group: 'Tenders',
  upload:
    'Portals take a PDF, a Word file or both, and the Download menu makes each. The buyer’s own documents decide what goes in: check this against them.',
  sections: [
    {
      name: 'Executive summary',
      match: /summary/i,
      missing: 'info',
      why: 'Many evaluators read it first.',
      text: '[What you offer, why it suits the buyer, and what it costs.]',
    },
    {
      name: 'Compliance matrix',
      match: /compliance matrix|statement of compliance/i,
      missing: 'warning',
      why: 'It shows the buyer where each requirement is answered. Documents, Templates and formats, “Answer a tender” builds one from the tender’s documents.',
    },
    {
      name: 'Team',
      match: /\bteam\b|personnel|curricul|\bcvs?\b|key people/i,
      missing: 'warning',
      why: 'Buyers ask who will do the work, with a short CV for each.',
      text: '[Who will do the work, and what each person brings.]',
    },
    {
      name: 'Pricing schedule',
      match: /pric(e|ing)|commercial|\bfees?\b/i,
      missing: 'warning',
      why: 'If the buyer wants prices in a separate file, keep them out of this one.',
      text: '[The price of each item, and what it assumes.]',
    },
    {
      name: 'Declarations',
      match: /declaration|conflicts? of interest/i,
      missing: 'warning',
      why: 'Buyers ask for conflicts of interest, insurance, and that the response is true.',
      text: '[Conflicts of interest, insurance, and that the response is accurate.]',
    },
  ],
  compliance: true,
  coverLetter: false,
};
