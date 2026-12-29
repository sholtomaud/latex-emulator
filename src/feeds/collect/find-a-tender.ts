/**
 * Find a Tender: UK public tenders, as Open Contracting releases
 * (find-tender.service.gov.uk/apidocumentation). It can't filter by subject,
 * so each night reads only what changed since the last, keeps the tenders for
 * research and development, and adds them to those it had.
 */
import { plainText, webUrl } from '../../literature/paper.ts';
import { day, list, obj } from '../feed.ts';
import type { Obj } from '../feed.ts';
import { askJson, shorten } from './collect.ts';
import type { Collecting, Found, Source } from './collect.ts';
import { RESEARCH_CPV } from './ted.ts';

const API =
  'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages';
const MAX_PAGES = 200;
const PAUSE = 500;
/** How far back the first night looks, in days. */
const FIRST = 30;

/** Every CPV code a tender or its items carry. */
function codes(tender: Obj): string[] {
  return [
    obj(tender.classification),
    ...list(tender.items).flatMap((i) => [
      obj(obj(i).classification),
      ...list(obj(i).additionalClassifications).map(obj),
    ]),
  ].map((c) => plainText(String(c.id ?? '')));
}

function amountOf(value: unknown): string {
  const { amount, currency } = obj(value);
  return typeof amount === 'number' && amount > 0
    ? `${plainText(currency)} ${amount.toLocaleString('en-US')}`.trim()
    : '';
}

function read(release: Obj): Found | null {
  const tender = obj(release.tender);
  const title = plainText(tender.title);
  const notice = plainText(release.id);
  const closes = day(obj(tender.tenderPeriod).endDate);
  if (
    !title ||
    !closes ||
    // Withdrawn or awarded; a tender without a status is still open.
    !['', 'active', 'planned'].includes(plainText(tender.status)) ||
    !/^[\w-]+$/.test(notice) ||
    !codes(tender).some((c) => c.startsWith(RESEARCH_CPV))
  )
    return null;
  return {
    id: `find-a-tender:${plainText(release.ocid)}`,
    kind: 'tender',
    title,
    summary: shorten(plainText(tender.description)),
    funder: plainText(obj(release.buyer).name),
    country: 'GB',
    url: `https://www.find-tender.service.gov.uk/Notice/${notice}`,
    opens: day(release.date),
    closes,
    forecast: false,
    amount: amountOf(tender.value),
    eligibility: [],
  };
}

export const findATender: Source = {
  id: 'find-a-tender',
  name: 'Find a Tender',
  url: 'https://www.find-tender.service.gov.uk/',
  licence: 'Open Government Licence v3.0',
  async collect(run: Collecting) {
    const from =
      run.since ||
      new Date(Date.parse(run.today) - FIRST * 86_400_000).toISOString();
    const found = new Map<string, Found>(run.previous.map((o) => [o.id, o]));
    let url = `${API}?${new URLSearchParams({
      stages: 'tender',
      limit: '100',
      updatedFrom: from.slice(0, 19),
    })}`;
    // Read newest or oldest first, a tender's latest release is the one kept.
    const dated = new Map<string, string>();
    for (let page = 0; url && page < MAX_PAGES; page++) {
      if (page) await run.pause(PAUSE);
      const answer = obj(await askJson(run, url));
      for (const release of list(answer.releases).map(obj)) {
        const id = `find-a-tender:${plainText(release.ocid)}`;
        const at = plainText(release.date);
        if (at < (dated.get(id) ?? '')) continue;
        dated.set(id, at);
        const tender = read(release);
        if (tender) found.set(id, tender);
        else found.delete(id);
      }
      const next = webUrl(obj(answer.links).next);
      url = next.startsWith(API) ? next : '';
    }
    return [...found.values()];
  },
};
