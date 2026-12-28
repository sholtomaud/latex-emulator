/**
 * The citation checker (ADR 0039): on request, every work the document
 * cites is looked up for retraction notices, and every citing sentence is
 * checked against what its source says. Findings are comment threads on
 * the sentence. One citation at a time, in document order. A claim is
 * sent to the model once for what there is to read of its source; an
 * edit, or more of the source, sends it again. Everything it touches is
 * passed in, so this is tested in Node.
 */
import { Store } from '../../core/store.ts';
import type { CommentsController } from '../../comments/comments-controller.ts';
import type { Thread } from '../../comments/threads.ts';
import {
  checkRetraction,
  retractedInTitle,
} from '../../references/retractions.ts';
import { SourceReader, workFor } from '../../references/source-evidence.ts';
import type { PluginCall, Work } from '../../references/source-evidence.ts';
import {
  CITATION_SYSTEM,
  citationMessage,
  findingPrefix,
  judge,
  retractionPrefix,
  retractionText,
} from './citation-verdict.ts';
import { citations, claimText } from './citing-sentences.ts';
import type { Citation } from './citing-sentences.ts';
import { findParagraph, reviewKey, threadsIn } from './paragraphs.ts';
import type { ReviewedStore } from './review-controller.ts';

export interface CitationCheckDeps {
  document(): { id: string; source: string };
  /** The references library: .bib sources by file name. */
  sources(): Record<string, string>;
  comments: CommentsController;
  /** The claims already checked, per document, as hashes. */
  checked: ReviewedStore;
  /** Why the model can't check claims now (not allowed, no key), or null. */
  problem(): string | null;
  zotero: PluginCall;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The model's answer; throws when it fails or is stopped. */
  ask(system: string, message: string, signal: AbortSignal): Promise<string>;
}

export interface CitationCheckState {
  running: boolean;
  /** What is happening, or what the last run found ('' before any). */
  status: string;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export class CitationChecks {
  readonly store = new Store<CitationCheckState>({
    running: false,
    status: '',
  });
  private deps: CitationCheckDeps;
  private abort: AbortController | null = null;

  constructor(deps: CitationCheckDeps) {
    this.deps = deps;
  }

  /** Another document is open: a run on the last one ends, unreported. */
  documentChanged(id: string) {
    if (id === this.documentId) return;
    this.documentId = id;
    this.abort?.abort();
    this.abort = null;
    this.store.setState({ running: false, status: '' });
  }
  private documentId: string | null = null;

  stop() {
    this.abort?.abort();
  }

  /**
   * Returns what it reports at the end. `retractionsOnly` asks no model
   * and reads no source.
   */
  async run({ retractionsOnly = false } = {}): Promise<string> {
    if (this.abort) return 'The citations are being checked already.';
    const abort = new AbortController();
    this.abort = abort;
    const { id, source } = this.deps.document();
    this.documentId = id;
    const report = (state: Partial<CitationCheckState>) => {
      // A run whose document was closed says nothing.
      if (this.abort === abort) this.store.setState(state);
    };
    report({ running: true, status: 'Looking up what you cite…' });
    let status: string;
    try {
      status = await this.check(
        id,
        source,
        retractionsOnly,
        abort.signal,
        (s) => report({ status: s })
      );
    } catch (e) {
      status = `Stopped: ${e instanceof Error ? e.message : String(e)}`;
    }
    report({ running: false, status });
    if (this.abort === abort) this.abort = null;
    return status;
  }

  private async check(
    id: string,
    source: string,
    retractionsOnly: boolean,
    signal: AbortSignal,
    say: (status: string) => void
  ): Promise<string> {
    const all = citations(source);
    if (!all.length) return 'This document cites nothing yet.';
    const works = new Map<string, Work | null>();
    for (const c of all)
      if (!works.has(c.key))
        works.set(c.key, workFor(this.deps.sources(), c.key));
    const total = count(all.length, 'citation');
    const seen = { comments: 0, supported: 0, unclear: 0, unread: 0, same: 0 };
    const unlisted = [...works.values()].filter((w) => !w).length;
    const tally = () =>
      [
        `${count(seen.comments, 'comment')} left.`,
        [
          [seen.supported, 'supported'],
          [seen.unclear, 'the source doesn’t settle'],
          [seen.unread, 'with no text or abstract to read'],
          [seen.same, 'unchanged since the last check'],
          [unlisted, 'not in your references'],
        ]
          .filter(([n]) => n)
          .map(([n, what]) => `${n} ${what}`)
          .join(', '),
      ].filter(Boolean);
    const sentences = (parts: (string | false)[]) =>
      parts
        .filter((p): p is string => !!p)
        .map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`))
        .join(' ');

    // Retractions first: they need no model.
    let failed = 0;
    for (const [key, work] of works) {
      if (signal.aborted) break;
      if (!work) continue;
      const r = work.doi
        ? await checkRetraction(work.doi, this.deps.fetch, signal)
        : null;
      if (signal.aborted) break;
      if (r?.state === 'failed') failed++;
      const flagged = r?.state === 'flagged' ? r : null;
      if (!flagged && !retractedInTitle(work.title)) continue;
      const at = all.find((c) => c.key === key)!;
      if (await this.flagRetracted(id, at, retractionText(key, flagged)))
        seen.comments++;
    }
    const noAnswer =
      failed > 0 &&
      `Couldn’t check ${count(failed, 'work')} for retractions: Crossref didn’t answer`;

    const problem = retractionsOnly ? '' : this.deps.problem();
    if (problem !== null && !signal.aborted)
      return sentences([
        `Checked ${total} for retractions only: ${tally().join(' ')}`,
        noAnswer,
        problem || false,
      ]);

    const reader = new SourceReader(this.deps.zotero);
    const slot = `${id}#citations`;
    const before = new Set(await this.deps.checked.get(slot));
    /** The claims in the document now that need no second look. */
    const settled = new Set<string>();
    let done = 0;
    let error = '';
    try {
      for (const c of all) {
        if (signal.aborted) break;
        say(`Checking citation ${done + 1} of ${all.length}…`);
        const work = works.get(c.key);
        if (work) {
          const evidence = await reader.read(work, claimText(c.text));
          if (signal.aborted) break;
          const hash = await reviewKey(
            JSON.stringify([c.key, c.text, evidence.basis])
          );
          if (evidence.basis === 'none') seen.unread++;
          else if (before.has(hash) || settled.has(hash)) {
            seen.same++;
            settled.add(hash);
          } else {
            const verdict = judge(
              await this.deps.ask(
                CITATION_SYSTEM,
                citationMessage(c.text, work, evidence),
                signal
              ),
              work,
              evidence
            );
            if (signal.aborted) break;
            if (verdict.outcome === 'finding') {
              if (await this.comment(id, c, verdict.text)) seen.comments++;
            } else {
              seen[verdict.outcome]++;
              if (verdict.outcome === 'supported') await this.putRight(id, c);
            }
            settled.add(hash);
          }
        }
        done++;
      }
    } catch (e) {
      if (!signal.aborted) error = e instanceof Error ? e.message : String(e);
    }
    // Stopped early: the claims not reached keep their last result.
    const finished = done === all.length;
    await this.deps.checked.put(slot, [
      ...(finished ? settled : new Set([...before, ...settled])),
    ]);
    const [left, rest] = tally();
    return sentences([
      finished
        ? `Checked ${total}: ${left}`
        : `Stopped after ${done} of ${total}${error ? `: ${error}` : ''}`,
      !finished && left,
      rest ?? false,
      noAnswer,
      reader.problem,
    ]);
  }

  /** Where the citing sentence is now; null when it changed or was closed. */
  private find(id: string, c: Citation) {
    const now = this.deps.document();
    return now.id === id &&
      this.deps.comments.store.getState().documentId === id
      ? findParagraph(now.source, c.text, c.start)
      : null;
  }

  /** Our own threads that begin so. */
  private threads(prefix: string): Thread[] {
    return this.deps.comments.store
      .getState()
      .threads.filter(
        (t) =>
          t.openedBy === 'assistant' && t.messages[0].text.startsWith(prefix)
      );
  }

  /** Once for each work, wherever it is cited, open or resolved. */
  private async flagRetracted(id: string, c: Citation, text: string) {
    const at = this.find(id, c);
    if (
      !at ||
      this.threads(retractionPrefix(c.key)).some(
        (t) => t.messages[0].text === text
      )
    )
      return false;
    await this.deps.comments.add({ ...at, quote: c.text }, text, 'assistant');
    return true;
  }

  /** The open thread a finding on this sentence already has. */
  private openThread(c: Citation, at: { start: number; end: number }) {
    return threadsIn(this.threads(findingPrefix(c.key)), at).find(
      (t) => t.status === 'open'
    );
  }

  private async comment(id: string, c: Citation, text: string) {
    const at = this.find(id, c);
    if (!at) return false;
    const { comments } = this.deps;
    const open = this.openThread(c, at);
    if (open) await comments.reply(open.id, 'assistant', text);
    else await comments.add({ ...at, quote: c.text }, text, 'assistant');
    return true;
  }

  private async putRight(id: string, c: Citation) {
    const at = this.find(id, c);
    const open = at && this.openThread(c, at);
    if (open) await this.deps.comments.resolve(open.id, true, 'assistant');
  }
}
