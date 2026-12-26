import { BaseComponent } from '../../core/base-component.ts';
import '../latex-document/latex-document.ts';
import '../latex-source-editor/latex-source-editor.ts';
import type {
  HostFigure,
  LatexDocumentElement,
  LatexPrintJob,
  LatexSourceEditorElement,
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
 */
export class LatexWorkbenchComponent
  extends BaseComponent
  implements LatexWorkbenchElement
{
  static tagName = 'latex-workbench';
  editor: LatexSourceEditorElement | null = null;
  preview: LatexDocumentElement | null = null;
  #value = '';
  #readOnly = false;
  #figures: HostFigure[] = [];
  #bibFiles: Record<string, string> = {};
  #images: Record<string, Blob> = {};
  /** Until there is a preview, which then holds it. */
  #zoom: LatexZoom = 'auto';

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
    const editor = this.querySelector('latex-source-editor')!;
    const preview = this.querySelector('latex-document')!;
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
