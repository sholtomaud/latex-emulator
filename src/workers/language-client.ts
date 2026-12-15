import type { Diagnostic } from '../latex/diagnostics.ts';
import type { CiteLookup, CiteLookupMode } from '../references/cite-lookup.ts';
import { isCiteResponse, isDiagnosticsResponse } from './language-protocol.ts';
import type {
  AnalyzeRequest,
  CiteRequest,
  LibraryMessage,
} from './language-protocol.ts';

/** Just what we use of a Worker, so the client is tested without one. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', fn: (e: { data: unknown }) => void): void;
  terminate(): void;
}

/**
 * The main thread's side of the language worker (ADR 0026). Each text gets
 * a new version; only the answer for the latest version is reported, with
 * the exact text it was computed for. Citation lookups are answered by id.
 */
export class LanguageClient {
  private worker: WorkerLike | null;
  private onResult: (source: string, diagnostics: Diagnostic[]) => void;
  private version = 0;
  private source: string | null = null;
  private library: Record<string, string> | null = null;
  private nextId = 0;
  private pending = new Map<number, (lookup: CiteLookup | null) => void>();

  constructor(
    worker: WorkerLike,
    onResult: (source: string, diagnostics: Diagnostic[]) => void
  ) {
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

  /** The references library, indexed in the worker; sent when it changes. */
  setLibrary(sources: Record<string, string>): void {
    if (!this.worker || sources === this.library) return;
    this.library = sources;
    const message: LibraryMessage = { type: 'library', sources };
    this.worker.postMessage(message);
  }

  /** The citation key at `offset` and the library entries for it. */
  cite(
    source: string,
    offset: number,
    mode: CiteLookupMode
  ): Promise<CiteLookup | null> {
    if (!this.worker) return Promise.resolve(null);
    const id = ++this.nextId;
    const request: CiteRequest = { type: 'cite', id, source, offset, mode };
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker!.postMessage(request);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
  }

  private receive(data: unknown): void {
    if (isCiteResponse(data)) {
      const resolve = this.pending.get(data.id);
      this.pending.delete(data.id);
      resolve?.(data.lookup);
      return;
    }
    if (!isDiagnosticsResponse(data)) return;
    if (data.version !== this.version || this.source === null) return;
    this.onResult(this.source, data.diagnostics);
  }
}
