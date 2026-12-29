/**
 * The public feeds (ADR 0068): JSON files collected every night by GitHub
 * Actions and published beside the app. This is their format, shared by the
 * collector that writes them and the app that reads them. Pure.
 *
 * Everything in a feed was written by someone else, so both sides read it
 * field by field.
 */
import { plainText, webUrl } from '../literature/paper.ts';

export type OpportunityKind =
  | 'grant'
  | 'fellowship'
  | 'scholarship'
  | 'prize'
  | 'tender'
  /** A government asking for evidence. */
  | 'consultation';

export interface Opportunity {
  /** The source's id, then its own: "grants.gov:12345". */
  id: string;
  kind: OpportunityKind;
  title: string;
  /** What it is for, shortened; '' when the source gives only a title. */
  summary: string;
  /** Who pays. */
  funder: string;
  /** Where the funder is: "US", "EU", "GB". */
  country: string;
  url: string;
  /** YYYY-MM-DD, or '' when it isn't known. */
  opens: string;
  closes: string;
  /** Announced, but not open yet. */
  forecast: boolean;
  /** As the source says it: "up to USD 500,000"; or ''. */
  amount: string;
  /** Who may apply, in the source's words. */
  eligibility: string[];
  /** The day a feed first had it. */
  added: string;
}

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  licence: string;
  /** When its entries were last read, as an ISO time; '' if never. */
  collected: string;
  /** Why this run kept the earlier entries, or ''. */
  problem: string;
}

export interface Feed {
  version: 1;
  collected: string;
  sources: FeedSource[];
  items: Opportunity[];
}

const KINDS: readonly OpportunityKind[] = [
  'grant',
  'fellowship',
  'scholarship',
  'prize',
  'tender',
  'consultation',
];

export type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A day as YYYY-MM-DD, or ''. */
export function day(value: unknown): string {
  const found = /^(\d{4}-\d{2}-\d{2})(?!\d)/.exec(String(value ?? ''))?.[1];
  return found && !Number.isNaN(Date.parse(found)) ? found : '';
}

function readItem(value: unknown): Opportunity[] {
  const v = obj(value);
  const item: Opportunity = {
    id: plainText(v.id),
    kind: KINDS.find((k) => k === v.kind) ?? 'grant',
    title: plainText(v.title),
    summary: plainText(v.summary),
    funder: plainText(v.funder),
    country: plainText(v.country),
    url: webUrl(v.url),
    opens: day(v.opens),
    closes: day(v.closes),
    forecast: v.forecast === true,
    amount: plainText(v.amount),
    eligibility: list(v.eligibility).map(plainText).filter(Boolean),
    added: day(v.added),
  };
  return item.id && item.title && item.url ? [item] : [];
}

/** A feed's text read back; null when it isn't one this version can read. */
export function parseFeed(text: string): Feed | null {
  let value: Obj;
  try {
    value = obj(JSON.parse(text));
  } catch {
    return null;
  }
  if (value.version !== 1) return null;
  return {
    version: 1,
    collected: plainText(value.collected),
    sources: list(value.sources).map((s) => {
      const v = obj(s);
      return {
        id: plainText(v.id),
        name: plainText(v.name),
        url: webUrl(v.url),
        licence: plainText(v.licence),
        collected: plainText(v.collected),
        problem: plainText(v.problem),
      };
    }),
    items: list(value.items).flatMap(readItem),
  };
}

/** Still worth showing on `today`: no deadline, or one not past. */
export const isOpen = (o: { closes: string }, today: string): boolean =>
  !o.closes || o.closes >= today;
