/**
 * Grants.gov: US federal funding (grants.gov/api/api-guide). Its search and
 * opportunity endpoints need no key. The search gives titles only, so each
 * new opportunity's description is asked for once and then kept.
 */
import { plainText } from '../../literature/paper.ts';
import { list, obj } from '../feed.ts';
import { postJson, shorten } from './collect.ts';
import type { Collecting, Found, Source } from './collect.ts';
import { kindOf } from './kind.ts';

const API = 'https://api.grants.gov/v1/api';
const PAGE = 250;
const MAX_PAGES = 40;
/** Descriptions asked for in one night; the rest wait for the next. */
export const MAX_DETAILS = 1500;
const PAUSE = 200;

/** "10/31/2026" as 2026-10-31. */
export function usDay(value: unknown): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? ''));
  return m ? `${m[3]}-${m[1]}-${m[2]}` : '';
}

/** An amount as the feed says it; Grants.gov writes "none" or 0 for unknown. */
export function upTo(ceiling: unknown): string {
  const n = Number(ceiling);
  return n > 0 ? `up to USD ${n.toLocaleString('en-US')}` : '';
}

/** Their descriptions are HTML in which a tag often stands for a space. */
const htmlText = (value: unknown) =>
  plainText(
    String(value ?? '').replace(/<(?:br|\/p|\/li|\/div)\b[^>]*>/gi, ' ')
  );

async function search(run: Collecting): Promise<Found[]> {
  const found: Found[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page) await run.pause(PAUSE);
    const answer = obj(
      await postJson(run, `${API}/search2`, {
        rows: PAGE,
        startRecordNum: page * PAGE,
        oppStatuses: 'forecasted|posted',
      })
    );
    const data = obj(answer.data);
    const hits = list(data.oppHits).map(obj);
    for (const h of hits) {
      const id = plainText(String(h.id ?? ''));
      const title = plainText(h.title);
      if (!/^\d+$/.test(id) || !title) continue;
      found.push({
        id: `grants.gov:${id}`,
        kind: kindOf(title),
        title,
        summary: '',
        funder: plainText(h.agency) || plainText(h.agencyName),
        country: 'US',
        url: `https://www.grants.gov/search-results-detail/${id}`,
        opens: usDay(h.openDate),
        closes: usDay(h.closeDate),
        forecast: h.oppStatus === 'forecasted',
        amount: '',
        eligibility: [],
      });
    }
    if (!hits.length || (page + 1) * PAGE >= Number(data.hitCount)) break;
  }
  return found;
}

async function describe(run: Collecting, item: Found): Promise<Found> {
  const id = Number(item.id.split(':')[1]);
  const data = obj(
    obj(await postJson(run, `${API}/fetchOpportunity`, { opportunityId: id }))
      .data
  );
  const about = { ...obj(data.forecast), ...obj(data.synopsis) };
  return {
    ...item,
    summary: shorten(htmlText(about.synopsisDesc ?? about.forecastDesc)),
    amount: upTo(about.awardCeiling),
    eligibility: list(about.applicantTypes)
      .map((t) => plainText(obj(t).description))
      .filter(Boolean),
  };
}

export const grantsGov: Source = {
  id: 'grants.gov',
  name: 'Grants.gov',
  url: 'https://www.grants.gov/',
  licence: 'US government work, public domain',
  async collect(run) {
    const known = new Map(run.previous.map((o) => [o.id, o]));
    let asked = 0;
    const items: Found[] = [];
    for (const item of await search(run)) {
      const old = known.get(item.id);
      if (old?.summary) {
        const { summary, amount, eligibility } = old;
        items.push({ ...item, summary, amount, eligibility });
        continue;
      }
      if (asked >= MAX_DETAILS) {
        items.push(item);
        continue;
      }
      asked++;
      await run.pause(PAUSE);
      // Its title alone is still worth listing; tomorrow asks again.
      items.push(await describe(run, item).catch(() => item));
    }
    return items;
  },
};
