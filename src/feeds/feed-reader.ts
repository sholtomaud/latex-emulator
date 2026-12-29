/**
 * Reading the published feeds in the app (ADR 0068): each file whole, at
 * most a few times a day, and the last copy kept for when there is no
 * network. Everything it touches is passed in.
 */
import { parseFeed } from './feed.ts';
import type { Feed } from './feed.ts';
import { parseJournals } from './journals.ts';
import type { JournalFacts } from './journals.ts';

export interface ReaderDeps {
  /** The text of a feed's file, or an error. */
  fetch(file: string): Promise<string>;
  /** The copy kept on this device. */
  keep(file: string, text: string): Promise<void>;
  kept(file: string): Promise<string | null>;
  now(): number;
}

const AGAIN = 6 * 3600_000;

export class FeedReader {
  private deps: ReaderDeps;
  private read = new Map<string, { value: unknown; at: number }>();

  constructor(deps: ReaderDeps) {
    this.deps = deps;
  }

  /** A feed, or null when there is neither a published one nor a copy. */
  get(file: string): Promise<Feed | null> {
    return this.load(file, parseFeed);
  }

  /** The open-access journals by ISSN; empty when they can't be read. */
  async journals(): Promise<Map<string, JournalFacts>> {
    const read = (text: string) => {
      const facts = parseJournals(text);
      return facts.size ? facts : null;
    };
    return (await this.load('journals.json', read)) ?? new Map();
  }

  private async load<T>(
    file: string,
    parse: (text: string) => T | null
  ): Promise<T | null> {
    const had = this.read.get(file) as { value: T; at: number } | undefined;
    if (had && this.deps.now() - had.at < AGAIN) return had.value;
    let value: T | null = null;
    try {
      const text = await this.deps.fetch(file);
      value = parse(text);
      if (value) await this.deps.keep(file, text).catch(() => {});
    } catch {
      // Offline, or not published: the copy below will do.
    }
    if (value) {
      this.read.set(file, { value, at: this.deps.now() });
      return value;
    }
    return (
      had?.value ?? parse((await this.deps.kept(file).catch(() => null)) ?? '')
    );
  }
}
