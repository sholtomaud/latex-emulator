/**
 * Alerts for funding and tenders (#79, ADR 0068): off until the author turns
 * them on for a document, then the published feeds are matched with its
 * keywords on this device. Everything it touches is passed in.
 */
import { Store } from '../core/store.ts';
import { isOpen } from '../feeds/feed.ts';
import type { Feed, FeedSource, Opportunity } from '../feeds/feed.ts';
import { suggestKeywords } from '../feeds/keywords.ts';
import { matchItems, topicWords } from '../feeds/match.ts';
import type { Match } from '../feeds/match.ts';
import { topicOf } from '../literature/radar/topic.ts';

export interface AlertsDeps {
  feed(file: string): Promise<Feed | null>;
  /** YYYY-MM-DD. */
  today(): string;
  readPref(key: string): string | null;
  writePref(key: string, value: string): void;
}

export const SHOW = {
  all: 'Everything',
  funding: 'Grants and prizes',
  people: 'Fellowships and scholarships',
  tenders: 'Tenders',
} as const;
export type Show = keyof typeof SHOW;

const SHOWS: Record<Show, (o: Opportunity) => boolean> = {
  all: () => true,
  funding: (o) => o.kind === 'grant' || o.kind === 'prize',
  people: (o) => o.kind === 'fellowship' || o.kind === 'scholarship',
  tenders: (o) => o.kind === 'tender',
};

export interface AlertsState {
  documentId: string | null;
  on: boolean;
  /** The keywords, as the author edits them. */
  words: string;
  show: Show;
  /** A country's code, or '' for all. */
  country: string;
  status: string;
  matches: Match<Opportunity>[];
  /** How many matches the author hasn't seen. */
  fresh: number;
  /** Entries first listed after this day are marked new. */
  seen: string;
  sources: FeedSource[];
}

interface Saved {
  on?: boolean;
  words?: string;
  show?: Show;
  country?: string;
  seen?: string;
  hidden?: string[];
}

const PREF = 'alerts';
const FILES = ['grants.json', 'tenders.json'];
const MOST = 30;
/** Older than this, in days, the feeds are said to be old. */
const STALE = 4;
const DAY = 86_400_000;

const nothing = { status: '', matches: [], fresh: 0, sources: [] };

const text = (v: unknown) => (typeof v === 'string' ? v : '');

export class Alerts {
  readonly store = new Store<AlertsState>({
    documentId: null,
    on: false,
    words: '',
    show: 'all',
    country: '',
    seen: '',
    ...nothing,
  });
  private deps: AlertsDeps;
  private items: Opportunity[] = [];
  private hidden = new Set<string>();
  /** The day the newest entry was listed. */
  private newest = '';

  constructor(deps: AlertsDeps) {
    this.deps = deps;
  }

  private saved(): Record<string, Saved> {
    try {
      const v: unknown = JSON.parse(this.deps.readPref(PREF) ?? '{}');
      return v && typeof v === 'object' ? (v as Record<string, Saved>) : {};
    } catch {
      return {};
    }
  }

  /** `seen` only when it moves: what is new stays marked until next time. */
  private save(seen?: string) {
    const { documentId, on, words, show, country } = this.store.getState();
    if (!documentId) return;
    const all = this.saved();
    const was = all[documentId];
    all[documentId] = {
      on,
      words,
      show,
      country,
      seen: seen ?? text(was?.seen),
      hidden: [...this.hidden],
    };
    this.deps.writePref(PREF, JSON.stringify(all));
  }

  /** Another document is open. */
  async follow(documentId: string): Promise<void> {
    if (documentId === this.store.getState().documentId) return;
    const was = this.saved()[documentId] ?? {};
    this.hidden = new Set(Array.isArray(was.hidden) ? was.hidden : []);
    this.store.setState({
      ...nothing,
      documentId,
      on: was.on === true,
      words: text(was.words),
      show: was.show && Object.hasOwn(SHOWS, was.show) ? was.show : 'all',
      country: text(was.country),
      seen: text(was.seen),
    });
    if (was.on === true) await this.check();
  }

  async setOn(on: boolean, source: string): Promise<void> {
    this.store.setState({ on });
    if (on && !this.store.getState().words) this.suggest(source);
    this.save();
    if (on) await this.check();
    else this.store.setState(nothing);
  }

  /** Keywords from the document, for the author to edit. */
  suggest(source: string) {
    const words = suggestKeywords(topicOf(source)).join(', ');
    if (words) this.choose({ words });
    else
      this.store.setState({
        status: 'Give the document a title or an abstract, or write keywords.',
      });
  }

  choose(change: Partial<Pick<AlertsState, 'words' | 'show' | 'country'>>) {
    this.store.setState(change);
    this.save();
    this.match();
  }

  hide(id: string) {
    this.hidden.add(id);
    this.save();
    this.match();
  }

  /** The author has the list in front of them. */
  markSeen() {
    if (!this.store.getState().on || !this.newest) return;
    if (this.saved()[this.store.getState().documentId!]?.seen === this.newest)
      return;
    this.save(this.newest);
    this.store.setState({ fresh: 0 });
  }

  /** Read the feeds, and match them. */
  async check(): Promise<void> {
    const { documentId } = this.store.getState();
    if (!this.items.length)
      this.store.setState({ status: 'Reading today’s opportunities…' });
    const read = (
      await Promise.all(FILES.map((file) => this.deps.feed(file)))
    ).filter((f) => f !== null);
    const now = this.store.getState();
    if (now.documentId !== documentId || !now.on) return;
    if (!read.length) {
      this.store.setState({
        status:
          'The list of opportunities can’t be reached. It is read again when you next open the app.',
      });
      return;
    }
    const today = this.deps.today();
    this.items = read.flatMap((f) => f.items).filter((o) => isOpen(o, today));
    this.newest = this.items.reduce((a, o) => (o.added > a ? o.added : a), '');
    // Forget what was hidden and has since closed.
    const ids = new Set(this.items.map((o) => o.id));
    this.hidden = new Set([...this.hidden].filter((id) => ids.has(id)));
    this.store.setState({ sources: read.flatMap((f) => f.sources) });
    // The first time, all of it is new, so none of it is worth marking.
    if (!now.seen) {
      this.store.setState({ seen: this.newest });
      this.save(this.newest);
    }
    this.match();
  }

  private match() {
    const { on, words, show, country, seen, sources, documentId } =
      this.store.getState();
    if (!on || !sources.length) return;
    const wanted = topicWords(words);
    const all = matchItems(
      wanted,
      this.items.filter(
        (o) =>
          !this.hidden.has(o.id) &&
          SHOWS[show](o) &&
          (!country || o.country === country)
      )
    );
    const known = text(this.saved()[documentId!]?.seen) || seen;
    this.store.setState({
      matches: all.slice(0, MOST),
      fresh: all.slice(0, MOST).filter((m) => m.item.added > known).length,
      status: !wanted.length
        ? 'Write a few keywords to look for.'
        : !all.length
          ? 'Nothing open matches. Try fewer or broader keywords.'
          : all.length > MOST
            ? `The best ${MOST} of ${all.length} matches.`
            : `${all.length} ${all.length === 1 ? 'match' : 'matches'}.`,
    });
  }
}

/** Where the list comes from and how old it is, for the foot of the panel. */
export function sourcesText(sources: FeedSource[], today: string): string {
  return sources
    .map((s) => {
      const age = Math.floor(
        (Date.parse(today) - Date.parse(s.collected.slice(0, 10))) / DAY
      );
      const old = !s.collected
        ? ', not read yet'
        : age > STALE
          ? `, last read ${age} days ago`
          : '';
      return `${s.name} (${s.licence}${old})`;
    })
    .join('; ');
}
