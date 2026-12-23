import { BaseComponent } from '../../core/base-component.ts';
import type { LatexEditor } from '../../language/monaco.ts';
import type { Diagnostic } from '../../latex/diagnostics.ts';
import { diagnosticsFor } from '../../store/diagnostics-merge.ts';
import type { SourcedDiagnostics } from '../../store/diagnostics-merge.ts';
import { LanguageClient } from '../../workers/language-client.ts';
import { debounce } from '../../util/debounce.ts';
import { figureInsertion } from '../../embed/figures.ts';
import type { HostFigure, LatexSourceEditorElement } from '../../embed/api.ts';
import { upgradeProperties } from '../../embed/upgrade-properties.ts';
import template from './latex-source-editor.html?raw';
import style from './latex-source-editor.css?raw';

/** Short: the work is off the main thread, but each request is a full parse. */
const ANALYZE_MS = 100;

/**
 * The embeddable editor (ADR 0032): Monaco with the LaTeX grammar and the
 * language worker's syntax, lint and spelling findings as markers, with
 * the text set and read by the host page. Fires `latex-change` (detail:
 * the text) on every edit. A host that also shows a <latex-document>
 * passes its render findings (references, citations) to
 * `renderDiagnostics`, so the editor marks them too. No comments,
 * assistant or Zotero: those belong to the app.
 */
export class LatexSourceEditorComponent
  extends BaseComponent
  implements LatexSourceEditorElement
{
  static tagName = 'latex-source-editor';
  editor: LatexEditor | null = null;
  #value = '';
  #readOnly = false;
  #figures: HostFigure[] = [];
  /** Null until the host passes render findings: the worker's alone then. */
  #render: SourcedDiagnostics | null = null;
  #language: SourcedDiagnostics | null = null;
  #client: LanguageClient | null = null;
  #analyze = debounce(() => this.#client?.analyze(this.value), ANALYZE_MS);
  #loaded: Promise<void> | null = null;
  #running = false;

  constructor() {
    super(template, style);
  }

  get value(): string {
    return this.editor?.getValue() ?? this.#value;
  }
  set value(value: string) {
    this.#value = value;
    if (this.editor && this.editor.getValue() !== value)
      this.editor.setValue(value);
    this.#analyze();
  }

  get readOnly(): boolean {
    return this.#readOnly;
  }
  set readOnly(readOnly: boolean) {
    this.#readOnly = readOnly;
    this.editor?.setReadOnly(readOnly);
  }

  /** The host's figures, offered in \includegraphics{…} (#123). */
  get figures(): HostFigure[] {
    return this.#figures;
  }
  set figures(figures: HostFigure[]) {
    this.#figures = figures;
  }

  /** The document's render findings, for the exact source they came from. */
  set renderDiagnostics(value: { source: string; diagnostics: Diagnostic[] }) {
    this.#render = value;
    this.#show();
  }

  init() {
    upgradeProperties(this, [
      'value',
      'readOnly',
      'figures',
      'renderDiagnostics',
    ]);
    this.#start();
  }

  connectedCallback() {
    super.connectedCallback();
    if (!this.#running) this.#start();
  }

  disconnectedCallback() {
    // A move disconnects and reconnects at once: only a removal stops it.
    queueMicrotask(() => {
      if (!this.isConnected) this.#stop();
    });
  }

  #start() {
    this.#running = true;
    this.#startWorker();
    // After any load a removal interrupted, so two never build editors at once.
    this.#loaded = (this.#loaded ?? Promise.resolve()).then(() => this.#load());
  }

  /** Free the worker and Monaco; the text is kept for when it is put back. */
  #stop() {
    this.#running = false;
    this.#client?.dispose();
    this.#client = null;
    this.#language = null;
    this.#value = this.value;
    this.editor?.dispose();
    this.editor = null;
    const host = this.querySelector<HTMLElement>('.host');
    host?.replaceChildren();
    host?.setAttribute('data-loading', 'true');
  }

  /** Resolves once Monaco is showing the text. */
  whenLoaded(): Promise<void> {
    return this.#loaded ?? Promise.resolve();
  }

  /** Insert at the cursor, replacing the selection; one undo step. */
  insert(text: string): void {
    this.editor?.insert(text);
  }

  /** Insert a figure float at the cursor; false if the editor is read-only. */
  async insertFigure(figure: HostFigure): Promise<boolean> {
    await this.#loaded;
    if (!this.editor || this.#readOnly) return false;
    const { edits, caret } = figureInsertion(
      this.editor.getValue(),
      this.editor.caret(),
      figure
    );
    this.editor.applyEdits(edits, caret);
    return true;
  }

  focus(): void {
    this.editor?.focus();
  }

  async #load() {
    const host = this.querySelector<HTMLElement>('.host')!;
    const { createLatexEditor } = await import('../../language/monaco.ts');
    if (!this.#running || this.editor) return; // removed meanwhile
    this.editor = createLatexEditor(
      host,
      this.#value,
      (value) => {
        this.#value = value;
        this.#analyze();
        this.dispatchEvent(
          new CustomEvent<string>('latex-change', {
            bubbles: true,
            detail: value,
          })
        );
      },
      undefined,
      { figures: () => this.#figures }
    );
    this.editor.setReadOnly(this.#readOnly);
    host.removeAttribute('data-loading');
    this.#show();
  }

  #startWorker() {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(
        new URL('../../workers/language.worker.ts', import.meta.url),
        { type: 'module', name: 'language' }
      );
      const client = new LanguageClient(worker, (source, diagnostics) => {
        this.#language = { source, diagnostics };
        this.#show();
      });
      worker.addEventListener('error', () => {
        client.dispose();
        this.#client = null;
        this.#language = null;
      });
      this.#client = client;
      this.#analyze();
    } catch {
      // Without the worker the host's render findings are all we show.
    }
  }

  #show() {
    if (!this.editor) return;
    const text = this.editor.getValue();
    const own = this.#render ?? this.#language;
    if (!own) return;
    const diagnostics = diagnosticsFor(
      { ...own, language: this.#render ? this.#language : null },
      text
    );
    if (diagnostics) this.editor.setDiagnostics(text, diagnostics);
  }
}

if (!customElements.get(LatexSourceEditorComponent.tagName)) {
  customElements.define(
    LatexSourceEditorComponent.tagName,
    LatexSourceEditorComponent
  );
}
