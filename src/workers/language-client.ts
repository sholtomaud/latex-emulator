import type { Diagnostic } from '../latex/diagnostics.ts';
import type { CiteEntry } from '../references/cite-index.ts';
import type { StyleProfile } from '../latex/lint/style.ts';
import type { Section } from '../latex/sections.ts';
import type { FlatEdit, Repair } from '../quality/repair.ts';
import type { DocumentStats } from '../stats/document-stats.ts';
import {
  isCountResponse,
  isDiagnosticsResponse,
  isLibraryResponse,
  isRepairResponse,
  isTryResponse,
} from './language-protocol.ts';
import type {
  AnalyzeRequest,
  CountRequest,
  CountResponse,
  LibraryRequest,
  RepairRequest,
  RepairResponse,
  StyleRequest,
  TryRequest,
  TryResponse,
} from './language-protocol.ts';

/** What the worker found in a text, and the text's parts. */
export type ResultListener = (
  source: string,
  diagnostics: Diagnostic[],
  sections: Section[]
) => void;

/** The answers to questions, which carry an id. */
type Answer = RepairResponse | TryResponse | CountResponse;

/** Just what we use of a Worker, so the client is tested without one. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', fn: (e: { data: unknown }) => void): void;
  terminate(): void;
}

/**
 * The main thread's side of the language worker (ADR 0026). Each text gets
 * a new version; only the answer for the latest version is reported, with
 * the exact text it was computed for. The references library is indexed
 * in the worker; the index of the latest library is kept here.
 */
export class LanguageClient {
  private worker: WorkerLike | null;
  private onResult: ResultListener;
  private version = 0;
  private source: string | null = null;
  private library: Record<string, string> | null = null;
  private libraryVersion = 0;
  private index: CiteEntry[] | null = null;

  /** Questions waiting for their answer, by id; null: there won't be one. */
  private waiting = new Map<number, (answer: Answer | null) => void>();
  private lastId = 0;

  constructor(worker: WorkerLike, onResult: ResultListener) {
    this.worker = worker;
    this.onResult = onResult;
    worker.addEventListener('message', (e) => this.receive(e.data));
  }

  analyze(source: string): void {
    if (!this.worker || source === this.source) return;
    this.source = source;
    const request: AnalyzeRequest = {
      type: 'analyze',
      version: ++this.version,
      source,
    };
    this.worker.postMessage(request);
  }

  /** The document's house style; its findings follow for the latest text. */
  setStyle(style: StyleProfile | null): void {
    const request: StyleRequest = { type: 'style', style };
    this.worker?.postMessage(request);
  }

  /** The references library, indexed in the worker; sent when it changes. */
  setLibrary(sources: Record<string, string>): void {
    if (!this.worker || sources === this.library) return;
    this.library = sources;
    this.index = null;
    const request: LibraryRequest = {
      type: 'library',
      version: ++this.libraryVersion,
      sources,
    };
    this.worker.postMessage(request);
  }

  /** The latest library's entries, or null until the worker has indexed it. */
  entries(): CiteEntry[] | null {
    return this.index;
  }

  /** The rules' own fixes that hold up (ADR 0050); null without a worker. */
  async repair(source: string): Promise<Repair | null> {
    const answer = await this.ask({ type: 'repair', source });
    return answer?.type === 'repair' ? answer.repair : null;
  }

  /** The findings these edits would bring; null without a worker. */
  async tryEdits(
    source: string,
    edits: FlatEdit[]
  ): Promise<Diagnostic[] | null> {
    const answer = await this.ask({ type: 'try', source, edits });
    return answer?.type === 'try' ? answer.introduced : null;
  }

  /** What a text holds (#230); null without a worker. */
  async count(source: string): Promise<DocumentStats | null> {
    const answer = await this.ask({ type: 'count', source });
    return answer?.type === 'count' ? answer.stats : null;
  }

  private ask(
    question:
      | Omit<RepairRequest, 'id'>
      | Omit<TryRequest, 'id'>
      | Omit<CountRequest, 'id'>
  ): Promise<Answer | null> {
    const { worker } = this;
    if (!worker) return Promise.resolve(null);
    const id = ++this.lastId;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      worker.postMessage({ ...question, id });
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
  }

  private receive(data: unknown): void {
    if (isLibraryResponse(data)) {
      if (data.version === this.libraryVersion) this.index = data.entries;
      return;
    }
    if (
      isRepairResponse(data) ||
      isTryResponse(data) ||
      isCountResponse(data)
    ) {
      this.waiting.get(data.id)?.(data);
      this.waiting.delete(data.id);
      return;
    }
    if (!isDiagnosticsResponse(data)) return;
    if (data.version !== this.version || this.source === null) return;
    this.onResult(this.source, data.diagnostics, data.sections);
  }
}
