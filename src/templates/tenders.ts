import {
  TENDER_END,
  TENDER_PREAMBLE,
  responseDocument,
} from '../tender/matrix.ts';
import type { Template } from './templates.ts';

/**
 * Responses to tenders (ADR 0072). "Answer a tender" writes one from the
 * buyer's own requirements; these are for starting without them. Pure.
 */

const RESPONSE = responseDocument('[Tender title and number]', [
  {
    id: '1.1',
    text: '[The buyer’s requirement, word for word.]',
    kind: 'must',
    heading: 'Technical response',
  },
  {
    id: '1.2',
    text: '[Another requirement.]',
    kind: 'should',
    heading: 'Technical response',
  },
]);

const QUOTATION = String.raw`${TENDER_PREAMBLE}
\title{Quotation for [work]}
\author{[Company name]}
\date{\today}

\begin{document}
% If the buyer limits the length, write it here, as in "limit: 6 pages".
\maketitle

\section{Summary}
[What you offer, and what it costs.]

\section{Approach}
[What you will do, in what order, and what the buyer receives.]

\section{Timetable}
[When each part is done.]

${TENDER_END}
\end{document}
`;

export const TENDERS: readonly Template[] = [
  {
    id: 'tender',
    name: 'Tender response',
    group: 'Tenders',
    description: 'Answers, team, prices, declarations and a compliance matrix.',
    source: RESPONSE,
    pack: 'tender',
  },
  {
    id: 'quotation',
    name: 'Quotation',
    group: 'Tenders',
    description: 'A short offer: approach, timetable, team and prices.',
    source: QUOTATION,
    pack: 'tender',
  },
];
