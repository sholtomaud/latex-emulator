/**
 * TED: public tenders in the EU (docs.ted.europa.eu/api). Its search needs
 * no key. Only research and development services: all of TED would be far
 * too much to download.
 */
import { plainText } from '../../literature/paper.ts';
import { list, obj } from '../feed.ts';
import { postJson, shorten } from './collect.ts';
import type { Collecting, Found, Source } from './collect.ts';
import { nextDeadline } from './eu-portal.ts';

const API = 'https://api.ted.europa.eu/v3/notices/search';
/** Research and development services, in the Common Procurement Vocabulary. */
export const RESEARCH_CPV = '73';
/** Contract notices: tenders still to be answered. */
const QUERY = `classification-cpv IN (${RESEARCH_CPV}000000) AND notice-type IN (cn-standard cn-social cn-desg) AND publication-date >= today(-180)`;
const FIELDS = [
  'publication-number',
  'notice-title',
  'description-proc',
  'buyer-name',
  'publication-date',
  'deadline-receipt-tender-date-lot',
];
const PAGE = 250;
const MAX_PAGES = 40;
const PAUSE = 1000;

/** A text given by language: English if there is one, else the first. */
export function inEnglish(value: unknown): string {
  if (typeof value === 'string') return plainText(value);
  if (Array.isArray(value)) return inEnglish(value[0]);
  const languages = obj(value);
  const [first] = Object.values(languages);
  return first === undefined ? '' : inEnglish(languages.eng ?? first);
}

function read(notice: unknown, today: string): Found[] {
  const n = obj(notice);
  const number = plainText(n['publication-number']);
  const title = inEnglish(n['notice-title']);
  if (!/^\d+-\d{4}$/.test(number) || !title) return [];
  const closes = nextDeadline(n['deadline-receipt-tender-date-lot'], today);
  return [
    {
      id: `ted:${number}`,
      kind: 'tender',
      title,
      summary: shorten(inEnglish(n['description-proc'])),
      funder: inEnglish(n['buyer-name']),
      country: 'EU',
      url: `https://ted.europa.eu/en/notice/-/detail/${number}`,
      opens: nextDeadline([n['publication-date']], today),
      closes,
      forecast: false,
      amount: '',
      eligibility: [],
    },
  ];
}

export const ted: Source = {
  id: 'ted',
  name: 'TED (Tenders Electronic Daily)',
  url: 'https://ted.europa.eu/',
  licence: 'European Union, CC BY 4.0',
  async collect(run: Collecting) {
    const found: Found[] = [];
    let token = '';
    for (let page = 0; page < MAX_PAGES; page++) {
      if (page) await run.pause(PAUSE);
      const answer = obj(
        await postJson(run, API, {
          query: QUERY,
          fields: FIELDS,
          limit: PAGE,
          scope: 'ACTIVE',
          paginationMode: 'ITERATION',
          ...(token ? { iterationNextToken: token } : {}),
        })
      );
      const notices = list(answer.notices);
      found.push(...notices.flatMap((n) => read(n, run.today)));
      token = plainText(answer.iterationNextToken);
      if (!token || notices.length < PAGE) break;
    }
    return found;
  },
};
