/**
 * What the commands need from the app around them (ADR 0053).
 * commands-service.ts wires it to the browser; tests use fake-host.ts.
 */
import type { MergedReferences } from '../references/duplicates.ts';
import type { AddedEntry } from '../workspace/bib-library.ts';
import type { Role } from '../assistant/roles.ts';
import type { CommentsController } from '../comments/comments-controller.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { Range } from '../latex/source.ts';
import type { Recalled } from '../literature/recall/recall.ts';
import type { CiteChecker } from '../references/cite-check.ts';
import type { LookupResult } from '../references/lookup.ts';
import type { HElement } from '../render/hnode.ts';

export type ZoteroCall = (
  name: string,
  args: Record<string, unknown>
) => Promise<{ ok: true; result: unknown } | { ok: false; message: string }>;

/** An edit checked against the document as it is now. */
export interface PreparedEdit extends Range {
  /** The text it replaces. */
  quote: string;
  text: string;
  /** Why, in the caller's words. */
  intent: string;
}

/** How long the typeset document is, measured in the preview. */
export interface Layout {
  /** Lines of text, mathematics left out. */
  lines: number;
  /** From its height: the browser decides the real pages when printing. */
  estimated_pages: number;
}

/** What reading, checking and editing a document takes: also an embed's host (ADR 0056). */
export interface DocumentHost {
  /** The open document; null when there is none, or it may not be read. */
  document(): { name: string; source: string } | null;
  /** The references library, and whether what is cited exists (ADR 0034). */
  citations: Pick<CiteChecker, 'search' | 'check' | 'keysIn' | 'ensure'>;
  /** What to do about a citation that doesn't exist, where it isn't the app's. */
  citationHelp?: string;
  /** The library's .bib files by name. */
  bibFiles(): Record<string, string>;
  /**
   * Put an edit in the document as a tracked change that waits for the
   * author (ADR 0035); its id, or null when it can't be edited now.
   */
  suggest(edit: PreparedEdit, by: string): string | null;
  /** Make an edit; false when it can't be edited now. */
  edit(edit: PreparedEdit, by: string): boolean;
  /** The findings on exactly this text, once they are in. */
  findings(source: string): Promise<{
    diagnostics: Diagnostic[];
    /** False: they didn't come in time, or some are missing. */
    complete: boolean;
  }>;
  /** The document as it would be typeset; null when it can't be. */
  render(source: string): Promise<HElement | null>;
  /** The preview's measurements; null when it isn't showing. */
  layout(): Layout | null;
}

export interface CommandHost extends DocumentHost {
  comments: CommentsController;
  /** The assistant's role in this call (ADR 0089); left out for an agent. */
  role?: () => Role;
  /** Look a DOI, an arXiv ID or a web address up (ADR 0008). */
  lookup(input: string): Promise<LookupResult>;
  /**
   * Add an entry to the document's .bib file, unless the library has the
   * work already (ADR 0100); where it is now.
   */
  addEntry(key: string, text: string): Promise<AddedEntry>;
  /**
   * Make one entry of duplicates: the surest ones, or a pair someone says
   * are one work. Why it can't be done, or what it did.
   */
  mergeReferences(
    pair: { keep: string; drop: string } | null,
    by: string
  ): Promise<string | MergedReferences>;
  zotero: ZoteroCall;
  /** Passages of the author's indexed papers (ADR 0057), best first. */
  recall(query: string, limit: number): Promise<Recalled[]>;
  /**
   * For the reviewer (ADR 0025 §3): the paragraph under review, where it
   * is now (null once it has changed). New comments must quote it.
   */
  scope?: () => Range | null;
  /** Save a version (ADR 0006) of the document as it is. */
  saveVersion(bump: 'patch' | 'minor' | 'major'): Promise<{
    version: string;
    created: boolean;
  } | null>;
}
