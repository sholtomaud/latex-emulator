/**
 * Do the citation keys in a piece of LaTeX exist (ADR 0034)? Checked
 * against the references library, then Zotero; a key found in neither gets
 * the closest real references. A language model writes plausible keys for
 * works that don't exist, so nothing it cites is taken on trust.
 *
 * A lookup sends Zotero the key's author and year, never document text.
 * Pure: the library and the search are passed in.
 */
import { parse } from '../latex/parser/parser.ts';
import { CITE_COMMANDS } from '../latex/commands/registry.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import { indexLibrary } from './cite-index.ts';
import type { CiteEntry } from './cite-index.ts';
import { cslToEntry } from './csl.ts';
import { asciiFold } from './keys.ts';
import { entryWork } from './same-work.ts';
import { entryFromCsl } from './lookup.ts';
import { serializeEntry } from './serialize.ts';
import type { ZoteroSuggestion } from './zotero-suggest.ts';
import type { ZoteroHit, ZoteroSearch } from './zotero.ts';

export interface CitedKey extends Range {
  key: string;
}

/** Every key in the text's citation commands, with where it is. */
export function citeKeyRanges(text: string): CitedKey[] {
  const out: CitedKey[] = [];
  walk(parse(text).root.children, (n) => {
    if (
      n.kind !== 'command' ||
      !(CITE_COMMANDS.has(n.name) || n.name === 'nocite')
    )
      return;
    const arg = n.args.filter((a) => !a.optional).at(-1);
    if (!arg || text[arg.range.start] !== '{') return;
    const list = text.slice(arg.range.start + 1, arg.range.end);
    for (const m of list.matchAll(/[^\s,{}]+/g)) {
      if (m[0] === '*') continue;
      const start = arg.range.start + 1 + m.index;
      out.push({ key: m[0], start, end: start + m[0].length });
    }
  });
  return out;
}

/** The text with one citation key replaced wherever it is cited. */
export function renameCiteKey(text: string, from: string, to: string): string {
  let out = text;
  for (const k of citeKeyRanges(text).reverse())
    if (k.key === from) out = out.slice(0, k.start) + to + out.slice(k.end);
  return out;
}

/** A key's author, year and other words: author_topic_year, Smith2020, … */
function keyParts(key: string) {
  const year = /(?:1[5-9]|20)\d\d/.exec(key)?.[0] ?? '';
  const [author = '', ...words] = key
    .replace(year, ' ')
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length > 1);
  return { author, year, words };
}

/** What to look for in Zotero: the author and the year. */
export function searchTextFor(key: string): string {
  const { author, year } = keyParts(key);
  return author ? `${author} ${year}`.trim() : '';
}

/** A real reference close to a key that doesn't exist. */
export interface CiteCandidate {
  key: string;
  authors: string;
  year: string;
  title: string;
  from: 'library' | 'zotero';
  /** From Zotero: what to add to the library when it is used. */
  item?: ZoteroSuggestion;
}

export type CiteState =
  /** In the references library. */
  | 'library'
  /** Not in the library; Zotero hasn't been asked. */
  | 'unchecked'
  | 'checking'
  /** In Zotero: `item` is what to add. */
  | 'zotero'
  /** In neither. */
  | 'missing'
  /** Not in the library, and there is no connection to Zotero. */
  | 'no-zotero'
  /** Not in the library, and Zotero couldn't be searched (`message`). */
  | 'failed';

export interface CiteCheck {
  key: string;
  state: CiteState;
  item?: ZoteroSuggestion;
  /** Zotero has it, and so has the library, under this key: cite that. */
  known?: string;
  candidates: CiteCandidate[];
  message?: string;
}

/** A way to repair an undefined citation in the document. */
export interface CiteRepair {
  title: string;
  edit?: Range & { text: string };
  /** A Zotero item to add to the library. */
  add?: ZoteroSuggestion;
}

export interface CiteCheckerDeps {
  /** The references library: .bib sources by file name (a new object when it changes). */
  sources: () => Record<string, string>;
  /** Search Zotero; null when there is no connection to it. */
  search: (query: string) => Promise<ZoteroSearch | null>;
  /** Add a Zotero item to the library. */
  add: (item: ZoteroSuggestion) => Promise<unknown>;
}

const fold = (s: string) => asciiFold(s).toLowerCase();

/**
 * Close enough to offer: the same author, and the year or a word of the
 * topic too. The author alone would offer any of their works.
 */
function isClose(key: string, e: Omit<CiteCandidate, 'from'>): boolean {
  const want = keyParts(key);
  if (!want.author) return false;
  const who = `${fold(e.authors)} ${fold(keyParts(e.key).author)}`;
  if (!who.includes(fold(want.author))) return false;
  if (want.year && want.year === e.year) return true;
  const topic = `${fold(e.title)} ${fold(e.key)}`;
  return want.words.some((w) => w.length > 3 && topic.includes(fold(w)));
}

const MAX_CANDIDATES = 4;

/** 'change' whenever a lookup starts, ends, or is forgotten. */
export class CiteChecker extends EventTarget {
  private deps: CiteCheckerDeps;
  private asked = new Map<string, CiteCheck>();
  private pending = new Map<string, Promise<CiteCheck>>();
  private indexed: {
    sources: Record<string, string>;
    entries: CiteEntry[];
  } | null = null;

  constructor(deps: CiteCheckerDeps) {
    super();
    this.deps = deps;
  }

  private entries(): CiteEntry[] {
    const sources = this.deps.sources();
    if (this.indexed?.sources !== sources)
      this.indexed = { sources, entries: indexLibrary(sources) };
    return this.indexed.entries;
  }

  private inLibrary(key: string): boolean {
    const lower = key.toLowerCase();
    return this.entries().some((e) => e.key.toLowerCase() === lower);
  }

  /** Library entries with every word in their key, authors, year or title. */
  search(query: string, limit = 20): CiteEntry[] {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return this.entries()
      .filter((e) => {
        const text = fold(`${e.key} ${e.authors} ${e.year} ${e.title}`);
        return words.every((w) => text.includes(w));
      })
      .slice(0, limit);
  }

  /** What is known about a key now. Never asks Zotero. */
  view(key: string): CiteCheck {
    if (this.inLibrary(key)) return { key, state: 'library', candidates: [] };
    const known = this.asked.get(key);
    // What Zotero has may be in the library already, under a key of its own:
    // adding it again would make a duplicate (ADR 0100).
    const have = known?.item && this.sameInLibrary(known.item);
    const found = have
      ? [have]
      : (known?.candidates ?? []).map(
          (c) => (c.item && this.sameInLibrary(c.item)) || c
        );
    const candidates = [...(have ? [] : this.closeInLibrary(key)), ...found]
      .filter((c, i, all) => all.findIndex((x) => x.key === c.key) === i)
      .slice(0, MAX_CANDIDATES);
    if (have) return { key, state: 'missing', known: have.key, candidates };
    if (known) return { ...known, candidates };
    return {
      key,
      state: this.pending.has(key) ? 'checking' : 'unchecked',
      candidates,
    };
  }

  private sameInLibrary(item: ZoteroSuggestion): CiteCandidate | undefined {
    const same = entryWork(this.deps.sources(), item.text);
    const e = same && this.entries().find((x) => x.key === same.key);
    if (!e) return undefined;
    const { key, authors, year, title } = e;
    return { key, authors, year, title, from: 'library' };
  }

  private closeInLibrary(key: string): CiteCandidate[] {
    return this.entries()
      .filter((e) => isClose(key, e))
      .map(({ authors, year, title, key: k }) => ({
        key: k,
        authors,
        year,
        title,
        from: 'library' as const,
      }));
  }

  /** Look the key up, in Zotero if the library doesn't have it. */
  async check(key: string): Promise<CiteCheck> {
    const now = this.view(key);
    // A failure isn't an answer: ask again.
    if (['library', 'zotero', 'missing'].includes(now.state)) return now;
    let pending = this.pending.get(key);
    if (!pending) {
      pending = this.ask(key);
      this.pending.set(key, pending);
      this.asked.delete(key);
      this.changed();
      void pending.then((answer) => {
        // Forgotten meanwhile (reset): the answer may be out of date.
        if (this.pending.get(key) !== pending) return;
        this.pending.delete(key);
        this.asked.set(key, answer);
        this.changed();
      });
    }
    await pending;
    return this.view(key);
  }

  private async ask(key: string): Promise<CiteCheck> {
    const query = searchTextFor(key);
    if (!query) return { key, state: 'missing', candidates: [] };
    let found: ZoteroSearch | null;
    try {
      found = await this.deps.search(query);
    } catch (e) {
      found = { ok: false, message: String(e) };
    }
    if (!found) return { key, state: 'no-zotero', candidates: [] };
    if (!found.ok)
      return { key, state: 'failed', candidates: [], message: found.message };
    const taken = new Set(this.entries().map((e) => e.key));
    const candidates: CiteCandidate[] = [];
    for (const hit of found.hits) {
      const read = readHit(hit, key, taken);
      if (!read) continue;
      if (read.exact)
        return { key, state: 'zotero', item: read.item, candidates: [] };
      taken.add(read.item.key);
      const { key: k, authors, year, title } = read.item;
      const c = { key: k, authors, year, title, item: read.item };
      if (isClose(key, c)) candidates.push({ ...c, from: 'zotero' });
    }
    return { key, state: 'missing', candidates };
  }

  /** Look up every key a text cites that the library doesn't have. */
  checkText(text: string): Promise<CiteCheck[]> {
    return Promise.all(this.keysIn(text).map((key) => this.check(key)));
  }

  /** The keys a text cites, once each. */
  keysIn(text: string): string[] {
    return [...new Set(citeKeyRanges(text).map((k) => k.key))];
  }

  /**
   * Before the text goes into the document: add the works Zotero has to
   * the library. Returns the keys that exist nowhere it could look.
   */
  async ensure(text: string): Promise<string[]> {
    const missing: string[] = [];
    for (const c of await this.checkText(text))
      if (c.state === 'zotero') await this.deps.add(c.item!);
      else if (c.state !== 'library') missing.push(c.key);
    this.changed();
    return missing;
  }

  /** A candidate is used in place of a key: have it in the library. */
  async adopt(c: CiteCandidate): Promise<void> {
    if (c.item) await this.deps.add(c.item);
  }

  /** How to repair the undefined citations that touch [start, end]. */
  async repairs(
    text: string,
    start: number,
    end: number,
    /** Ask Zotero too (only when the author asked for fixes). */
    lookup: boolean
  ): Promise<CiteRepair[]> {
    const out: CiteRepair[] = [];
    for (const at of citeKeyRanges(text)) {
      if (at.end < start || at.start > end) continue;
      const c = lookup ? await this.check(at.key) : this.view(at.key);
      if (c.state === 'library') continue;
      if (c.item) out.push({ title: `Add ${c.key} from Zotero`, add: c.item });
      for (const x of c.candidates)
        out.push({
          title: `Cite ${x.key} instead${x.from === 'zotero' ? ', from Zotero' : ''} (${`${x.authors} ${x.year}`.trim()})`,
          edit: { start: at.start, end: at.end, text: x.key },
          ...(x.item ? { add: x.item } : {}),
        });
    }
    return out;
  }

  /** The library or the connection to Zotero changed: ask again. */
  reset() {
    this.asked.clear();
    this.pending.clear();
    this.changed();
  }

  private changed() {
    this.dispatchEvent(new Event('change'));
  }
}

/** A Zotero item as an entry; `exact` when it is the one `key` names. */
function readHit(
  hit: ZoteroHit,
  key: string,
  taken: Set<string>
): { exact: boolean; item: ZoteroSuggestion } | null {
  const about = { authors: hit.creators, year: hit.year, title: hit.title };
  try {
    const own = (hit.csl as Record<string, unknown>)['citation-key'];
    const names = [own, entryFromCsl(hit.csl, new Set()).key];
    const exact = names.some(
      (n) => typeof n === 'string' && n.toLowerCase() === key.toLowerCase()
    );
    const item = exact
      ? { key, text: serializeEntry(key, cslToEntry(hit.csl)) }
      : entryFromCsl(hit.csl, taken);
    return { exact, item: { key: item.key, text: item.text, ...about } };
  } catch {
    return null; // Not a CSL record.
  }
}
