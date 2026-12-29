/**
 * What open-access journals say of their own speed and fees (ADR 0068):
 * the Directory of Open Access Journals, cut down to what a choice of
 * journal needs and published with the other feeds. Pure.
 */
import { plainText } from '../literature/paper.ts';
import { list, obj } from './feed.ts';

export interface JournalFacts {
  /** From submission to publication, on average. */
  weeks: number | null;
  /** "1500 USD", "no fee", or '' when it isn't said. */
  fee: string;
}

export interface JournalFeed {
  version: 1;
  collected: string;
  licence: string;
  /** ISSNs joined by a space, weeks (0 when not said), fee. */
  journals: [string, number, string][];
}

export const ISSN = /^\d{4}-\d{3}[\dX]$/;

/** The feed by ISSN; empty when it can't be read. */
export function parseJournals(text: string): Map<string, JournalFacts> {
  const facts = new Map<string, JournalFacts>();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return facts;
  }
  if (obj(value).version !== 1) return facts;
  for (const row of list(obj(value).journals)) {
    const [issns, weeks, fee] = list(row);
    for (const issn of plainText(issns).split(' '))
      if (ISSN.test(issn))
        facts.set(issn, {
          weeks: typeof weeks === 'number' && weeks > 0 ? weeks : null,
          fee: plainText(fee),
        });
  }
  return facts;
}
