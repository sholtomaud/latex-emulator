import type { Diagnostic } from '../latex/diagnostics.ts';
import { isDiagnosticsResponse } from './language-protocol.ts';
import type { AnalyzeRequest } from './language-protocol.ts';

/** Just what we use of a Worker, so the client is tested without one. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', fn: (e: { data: unknown }) => void): void;
  terminate(): void;
}

/**
 * The main thread's side of the language worker (ADR 0026). Each text gets
 * a new version; only the answer for the latest version is reported, with
 * the exact text it was computed for.
 */
export class LanguageClient {
  private worker: WorkerLike | null;
  private onResult: (source: string, diagnostics: Diagnostic[]) => void;
  private version = 0;
  private source: string | null = null;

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

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private receive(data: unknown): void {
    if (!isDiagnosticsResponse(data)) return;
    if (data.version !== this.version || this.source === null) return;
    this.onResult(this.source, data.diagnostics);
  }
}
