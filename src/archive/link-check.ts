/**
 * Checking a document's links with the Internet Archive (ADR 0061), only
 * when the author asks. Pure: the network is passed in.
 */
import { Store } from '../core/store.ts';
import type { CitedLink } from './links.ts';
import { checkLife, findCopy } from './wayback.ts';
import type { ArchiveDeps, Copy, Life } from './wayback.ts';

export interface LinkResult {
  life: Life;
  /** null: never archived. */
  copy: Copy | null;
  /** Why it couldn't be checked. */
  problem: string;
}

export interface LinkCheckState {
  /** How many links are still to be checked. */
  left: number;
  results: Record<string, LinkResult>;
}

/** At once; archive.org slows down whoever asks faster. */
const LANES = 3;

export class LinkCheck {
  readonly store = new Store<LinkCheckState>({ left: 0, results: {} });
  private fetch: ArchiveDeps['fetch'];
  private now: () => number;
  private running: AbortController | null = null;

  constructor(fetch: ArchiveDeps['fetch'], now: () => number) {
    this.fetch = fetch;
    this.now = now;
  }

  async check(urls: string[]): Promise<void> {
    if (this.running || !urls.length) return;
    const running = (this.running = new AbortController());
    const queue = [...urls];
    this.store.setState({ left: queue.length });
    const lane = async () => {
      for (;;) {
        const url = queue.shift();
        if (!url || running.signal.aborted) return;
        const result = await this.one(url, running.signal);
        if (running.signal.aborted) return;
        const { results, left } = this.store.getState();
        this.store.setState({
          left: left - 1,
          results: { ...results, [url]: result },
        });
      }
    };
    await Promise.all(Array.from({ length: LANES }, lane));
    if (this.running === running) this.stop();
  }

  stop() {
    this.running?.abort();
    this.running = null;
    this.store.setState({ left: 0 });
  }

  private async one(url: string, signal: AbortSignal): Promise<LinkResult> {
    const deps = { fetch: this.fetch, signal };
    try {
      const [copy, life] = await Promise.all([
        findCopy(deps, url, this.now()),
        checkLife(deps, url),
      ]);
      return { copy, life, problem: '' };
    } catch (e) {
      return {
        copy: null,
        life: 'unknown',
        problem: e instanceof Error ? e.message : String(e),
      };
    }
  }
}

/** Needs attention first, then as cited. */
export function byNeed(
  links: CitedLink[],
  results: Record<string, LinkResult>
): CitedLink[] {
  const rank = ({ url }: CitedLink) => {
    const r = results[url];
    if (!r) return 2;
    if (r.life === 'gone') return 0;
    return r.copy || r.problem ? 2 : 1;
  };
  return [...links].sort((a, b) => rank(a) - rank(b));
}

/** "3 links: 1 is dead, 2 have no copy." */
export function summary(
  links: CitedLink[],
  results: Record<string, LinkResult>
): string {
  const known = links.flatMap(({ url }) => results[url] ?? []);
  if (!known.length) return '';
  const count = (test: (r: LinkResult) => boolean) => known.filter(test).length;
  const gone = count((r) => r.life === 'gone');
  const none = count((r) => !r.copy && !r.problem);
  const failed = count((r) => !!r.problem);
  const parts = [
    ...(gone ? [`${gone} no longer ${gone === 1 ? 'works' : 'work'}`] : []),
    ...(none
      ? [`${none} ${none === 1 ? 'has' : 'have'} no archived copy`]
      : []),
    ...(failed ? [`${failed} couldn’t be checked`] : []),
  ];
  return `Checked ${known.length} ${known.length === 1 ? 'link' : 'links'}: ${
    parts.join(', ') || 'all have an archived copy'
  }.`;
}
