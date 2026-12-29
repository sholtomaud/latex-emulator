/**
 * Reading the published feeds in the app (ADR 0068): each file whole, at
 * most a few times a day, and the last copy kept for when there is no
 * network. Everything it touches is passed in.
 */
import { parseFeed } from './feed.ts';
import type { Feed } from './feed.ts';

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
  private read = new Map<string, { feed: Feed; at: number }>();

  constructor(deps: ReaderDeps) {
    this.deps = deps;
  }

  /** A feed, or null when there is neither a published one nor a copy. */
  async get(file: string): Promise<Feed | null> {
    const had = this.read.get(file);
    if (had && this.deps.now() - had.at < AGAIN) return had.feed;
    let feed: Feed | null = null;
    try {
      const text = await this.deps.fetch(file);
      feed = parseFeed(text);
      if (feed) await this.deps.keep(file, text).catch(() => {});
    } catch {
      // Offline, or not published: the copy below will do.
    }
    if (feed) {
      this.read.set(file, { feed, at: this.deps.now() });
      return feed;
    }
    return (
      had?.feed ??
      parseFeed((await this.deps.kept(file).catch(() => null)) ?? '')
    );
  }
}
