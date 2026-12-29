/**
 * The EU Funding & Tenders Portal: calls for proposals, Horizon Europe's
 * among them. It answers the portal's own search page, whose public key is
 * "SEDIA". Each part of the form must say it is JSON, every value in an
 * answer's `metadata` is a list, and it can't filter by date
 * (github.com/AAAA-Coalition/funding-tenders-api-reference).
 */
import { plainText } from '../../literature/paper.ts';
import { day, list, obj } from '../feed.ts';
import { askJson, htmlText, shorten } from './collect.ts';
import type { Collecting, Found, Source } from './collect.ts';
import { kindOf } from './kind.ts';

const API =
  'https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***';
const PORTAL =
  'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/';
const PAGE = 100;
const MAX_PAGES = 40;
const PAUSE = 1200;
const GRANT = '1';
const FORTHCOMING = '31094501';
const OPEN = '31094502';

const json = (value: unknown) =>
  new Blob([JSON.stringify(value)], { type: 'application/json' });

function form(): FormData {
  const body = new FormData();
  body.append(
    'query',
    json({
      bool: {
        must: [
          { terms: { type: [GRANT] } },
          { terms: { status: [FORTHCOMING, OPEN] } },
        ],
      },
    })
  );
  body.append('languages', json(['en']));
  return body;
}

/** The next of a call's deadlines, or its last when all are past. */
export function nextDeadline(dates: unknown, today: string): string {
  const days = list(dates).map(day).filter(Boolean).sort();
  return days.find((d) => d >= today) ?? days.at(-1) ?? '';
}

function read(result: unknown, today: string): Found[] {
  const m = obj(obj(result).metadata);
  const first = (name: string) => list(m[name])[0];
  const topic = plainText(first('identifier'));
  const title = plainText(first('title')) || plainText(first('callTitle'));
  if (!topic || !title) return [];
  return [
    {
      id: `eu-portal:${topic}`,
      // A topic's own title rarely names the scheme; its call's does.
      kind: kindOf(`${title} ${plainText(first('callTitle'))}`),
      title,
      summary: shorten(htmlText(first('descriptionByte'))),
      funder: 'European Union',
      country: 'EU',
      url: PORTAL + encodeURIComponent(topic),
      opens: day(first('startDate')),
      closes: nextDeadline(m.deadlineDate, today),
      forecast: first('status') === FORTHCOMING,
      amount: '',
      eligibility: [],
    },
  ];
}

export const euPortal: Source = {
  id: 'eu-portal',
  name: 'EU Funding & Tenders Portal',
  url: 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/',
  licence: 'European Union, CC BY 4.0',
  async collect(run: Collecting) {
    const found: Found[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (page > 1) await run.pause(PAUSE);
      const answer = obj(
        await askJson(run, `${API}&pageSize=${PAGE}&pageNumber=${page}`, {
          method: 'POST',
          body: form(),
        })
      );
      const results = list(answer.results);
      found.push(...results.flatMap((r) => read(r, run.today)));
      if (!results.length || page * PAGE >= Number(answer.totalResults)) break;
    }
    return found;
  },
};
