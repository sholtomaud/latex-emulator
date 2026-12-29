import { BaseComponent } from '../../core/base-component.ts';
import '../latex-document/latex-document.ts';
import '../latex-source-editor/latex-source-editor.ts';
import type { LatexDocumentComponent } from '../latex-document/latex-document.ts';
import type { LatexSourceEditorComponent } from '../latex-source-editor/latex-source-editor.ts';
import { measureLayout } from '../../commands/measure-layout.ts';
import { embedHost, runEmbedCommand } from '../../embed/embed-commands.ts';
import { loadBstStyles } from '../../render/bst-styles.ts';
import { renderDocument } from '../../render/render-document.ts';
import type {
  HostFigure,
  LatexCommands,
  LatexDiagnostic,
  LatexPrintJob,
  LatexReferenceDetail,
  LatexSuggestion,
  LatexWorkbenchElement,
  LatexZoom,
} from '../../embed/api.ts';
import { upgradeProperties } from '../../embed/upgrade-properties.ts';
import template from './latex-workbench.html?raw';
import style from './latex-workbench.css?raw';

/**
 * The embeddable editor and preview in one element, wired together
 * (#126, ADR 0033): edits reach the preview, and its findings are marked in
 * the editor. The two elements' events bubble through it to the host.
 * The shared commands (ADR 0053) are methods on it (ADR 0056).
 */
export class LatexWorkbenchComponent
  extends BaseComponent
  implements LatexWorkbenchElement
{
  static tagName = 'latex-workbench';
  editor: LatexSourceEditorComponent | null = null;
  preview: LatexDocumentComponent | null = null;
  #value = '';
  #readOnly = false;
  #figures: HostFigure[] = [];
  #bibFiles: Record<string, string> = {};
  #images: Record<string, Blob> = {};
  /** Until there is a preview, which then holds it. */
  #zoom: LatexZoom = 'auto';
  #commands = embedHost({
    source: () => this.value,
    bibFiles: () => this.#bibFiles,
    addEntry: (key, file, text) => {
      this.bibFiles = { ...this.#bibFiles, [file]: text };
      this.dispatchEvent(
        new CustomEvent<LatexReferenceDetail>('latex-reference', {
          bubbles: true,
          detail: { key, file, bibFiles: this.#bibFiles },
        })
      );
    },
    suggest: (edit) => this.editor?.suggest(edit) ?? null,
    edit: (edit) => this.editor?.edit(edit) ?? false,
    findings: async () => {
      // What the preview finds (references, citations) goes to the editor.
      await this.preview?.ready();
      return (
        (await this.editor?.findings()) ?? { diagnostics: [], complete: false }
      );
    },
    render: async (source) =>
      renderDocument(source, {
        bibFiles: this.#bibFiles,
        bstStyles: await loadBstStyles(),
      }).tree,
    layout: () => measureLayout(this.preview?.preview?.frame.contentDocument),
  });

  constructor() {
    super(template, style);
  }

  get value(): string {
    return this.#value;
  }
  set value(value: string) {
    this.#value = value;
    if (this.editor) this.editor.value = value;
    if (this.preview) this.preview.source = value;
  }

  get readOnly(): boolean {
    return this.#readOnly;
  }
  set readOnly(readOnly: boolean) {
    this.#readOnly = readOnly;
    if (this.editor) this.editor.readOnly = readOnly;
  }

  get figures(): HostFigure[] {
    return this.#figures;
  }
  set figures(figures: HostFigure[]) {
    this.#figures = figures;
    if (this.editor) this.editor.figures = figures;
  }

  get bibFiles(): Record<string, string> {
    return this.#bibFiles;
  }
  set bibFiles(files: Record<string, string>) {
    this.#bibFiles = files;
    if (this.preview) this.preview.bibFiles = files;
  }

  get images(): Record<string, Blob> {
    return this.#images;
  }
  set images(images: Record<string, Blob>) {
    this.#images = images;
    if (this.preview) this.preview.images = images;
  }

  get zoom(): LatexZoom {
    return this.preview?.zoom ?? this.#zoom;
  }
  set zoom(zoom: LatexZoom) {
    this.#zoom = zoom;
    if (this.preview) this.preview.zoom = zoom;
  }

  init() {
    upgradeProperties(this, [
      'value',
      'readOnly',
      'figures',
      'bibFiles',
      'images',
      'zoom',
    ]);
    const editor = this.querySelector<LatexSourceEditorComponent>(
      'latex-source-editor'
    )!;
    const preview =
      this.querySelector<LatexDocumentComponent>('latex-document')!;
    this.editor = editor;
    this.preview = preview;
    // Before the host hears it: these listeners sit below the host's.
    editor.addEventListener('latex-change', (e) => {
      this.#value = e.detail;
      preview.source = e.detail;
    });
    preview.addEventListener('latex-rendered', (e) => {
      const { source, renderDiagnostics } = e.detail;
      editor.renderDiagnostics = { source, diagnostics: renderDiagnostics };
    });
    // The preview hasn't reported yet: nothing is complete without it.
    editor.renderDiagnostics = { source: '', diagnostics: [] };
    preview.bibFiles = this.#bibFiles;
    preview.images = this.#images;
    preview.source = this.#value;
    preview.zoom = this.#zoom;
    editor.figures = this.#figures;
    editor.readOnly = this.#readOnly;
    editor.value = this.#value;
  }

  whenLoaded(): Promise<void> {
    return this.editor?.whenLoaded() ?? Promise.resolve();
  }

  insert(text: string): void {
    this.editor?.insert(text);
  }

  insertFigure(figure: HostFigure): Promise<boolean> {
    return this.editor?.insertFigure(figure) ?? Promise.resolve(false);
  }

  getSource(): string {
    return this.value;
  }

  setSource(source: string): void {
    this.value = source;
  }

  async getDiagnostics(): Promise<LatexDiagnostic[]> {
    return (await this.#commands.findings(this.value)).diagnostics;
  }

  getSuggestions(): LatexSuggestion[] {
    return this.editor?.getSuggestions() ?? [];
  }

  acceptSuggestion(id: string): boolean {
    return this.editor?.acceptSuggestion(id) ?? false;
  }

  rejectSuggestion(id: string): boolean {
    return this.editor?.rejectSuggestion(id) ?? false;
  }

  /** A command as a method: it waits for the editor and the preview. */
  #command<K extends keyof LatexCommands>(method: K): LatexCommands[K] {
    return (async (args?: unknown) => {
      await Promise.all([this.whenLoaded(), this.preview?.ready()]);
      return runEmbedCommand(this.#commands, method, args);
    }) as LatexCommands[K];
  }
  getOutline = this.#command('getOutline');
  getNode = this.#command('getNode');
  check = this.#command('check');
  proposeEdit = this.#command('proposeEdit');
  applyEdit = this.#command('applyEdit');
  addReference = this.#command('addReference');

  focus(): void {
    this.editor?.focus();
  }

  print(job?: LatexPrintJob): Promise<void> {
    return this.preview?.print(job) ?? Promise.resolve();
  }

  projectFiles(): Promise<Record<string, Blob>> {
    return this.preview?.projectFiles() ?? Promise.resolve({});
  }
}

if (!customElements.get(LatexWorkbenchComponent.tagName)) {
  customElements.define(
    LatexWorkbenchComponent.tagName,
    LatexWorkbenchComponent
  );
}
