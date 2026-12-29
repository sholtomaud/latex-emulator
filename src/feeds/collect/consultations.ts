/**
 * Governments asking for evidence: proposed US rules open for comment
 * (federalregister.gov's API, public domain) and open UK consultations
 * (GOV.UK's search API, Open Government Licence). A paper can answer one.
 */
import { plainText } from '../../literature/paper.ts';
import { day, list, obj } from '../feed.ts';
import { askJson, shorten } from './collect.ts';
import type { Found, Source } from './collect.ts';

const found = (
  o: Pick<
    Found,
    | 'id'
    | 'title'
    | 'summary'
    | 'funder'
    | 'country'
    | 'url'
    | 'opens'
    | 'closes'
  >
): Found => ({
  ...o,
  kind: 'consultation',
  forecast: false,
  amount: '',
  eligibility: [],
});

const REGISTER = 'https://www.federalregister.gov/';
const FIELDS = [
  'document_number',
  'title',
  'abstract',
  'agencies',
  'publication_date',
  'comments_close_on',
  'html_url',
];

export const federalRegister: Source = {
  id: 'federal-register',
  name: 'US Federal Register',
  url: REGISTER,
  licence: 'US government work, public domain',
  async collect(run) {
    // It lists at most 1,000 at once; about that many are open at any time.
    const query = new URLSearchParams([
      ['conditions[type][]', 'PRORULE'],
      ['conditions[comment_date][gte]', run.today],
      ['per_page', '1000'],
      ['order', 'newest'],
      ...FIELDS.map((f) => ['fields[]', f]),
    ]);
    const answer = obj(
      await askJson(run, `${REGISTER}api/v1/documents.json?${query}`)
    );
    return list(answer.results).flatMap((r) => {
      const d = obj(r);
      const number = plainText(d.document_number);
      const url = plainText(d.html_url);
      if (!number || !url.startsWith(REGISTER)) return [];
      return found({
        id: `federal-register:${number}`,
        title: plainText(d.title),
        summary: shorten(plainText(d.abstract)),
        funder: list(d.agencies)
          .map((a) => plainText(obj(a).name))
          .filter(Boolean)
          .join(', '),
        country: 'US',
        url,
        opens: day(d.publication_date),
        closes: day(d.comments_close_on),
      });
    });
  },
};

const GOV_UK = 'https://www.gov.uk';

export const govUk: Source = {
  id: 'gov-uk',
  name: 'GOV.UK consultations',
  url: `${GOV_UK}/search/policy-papers-and-consultations`,
  licence: 'Open Government Licence v3.0',
  async collect(run) {
    const query = new URLSearchParams({
      filter_content_store_document_type: 'open_consultation',
      count: '1000',
      fields: 'title,description,link,public_timestamp,organisations,end_date',
    });
    const answer = obj(
      await askJson(run, `${GOV_UK}/api/search.json?${query}`)
    );
    return list(answer.results).flatMap((r) => {
      const d = obj(r);
      const link = plainText(d.link);
      if (!/^\/[\w-][\w/.-]*$/.test(link)) return [];
      return found({
        id: `gov-uk:${link}`,
        title: plainText(d.title),
        summary: shorten(plainText(d.description)),
        funder: list(d.organisations)
          .map((o) => plainText(obj(o).title))
          .filter(Boolean)
          .join(', '),
        country: 'GB',
        url: GOV_UK + link,
        opens: day(d.public_timestamp),
        closes: day(d.end_date),
      });
    });
  },
};
