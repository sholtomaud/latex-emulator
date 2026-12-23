/**
 * The embeddable components' public interface (ADR 0032, 0033), for host
 * pages. This file is the type declarations the build ships, as it is
 * (latex-emulator.d.ts): it holds declarations only and imports nothing. The
 * components implement these interfaces, so the two cannot drift apart.
 *
 * Versioned with API_VERSION in version.ts: a change that breaks a host
 * raises the major number.
 */

/** This interface's version, e.g. "1.0.0". */
export declare const API_VERSION: string;

/** A figure the host can supply: a diagram, or a chart of a run. */
export interface HostFigure {
  /** Its file's name in `images`, e.g. "figures/run-1-levels.svg". */
  name: string;
  /** What the author sees when choosing it. Plain text. */
  title?: string;
  /** The caption written with it (default: the title). Plain text. */
  caption?: string;
  /** Its \label (default: "fig:" and the file's name). */
  label?: string;
  /** Its width as LaTeX writes it (default: "\\linewidth"). */
  width?: string;
}

/** Something to fix in the document. `start` and `end` are UTF-16 offsets. */
export interface LatexDiagnostic {
  range: { start: number; end: number };
  severity: 'error' | 'warning' | 'info' | 'hint';
  /** Stable, e.g. "ref/missing-image". */
  code: string;
  message: string;
  source: 'syntax' | 'lint' | 'spell' | 'ref';
  fixes?: {
    title: string;
    edits: { range: { start: number; end: number }; text: string }[];
  }[];
}

/** `latex-rendered`: what the preview now shows. */
export interface LatexRenderedDetail {
  source: string;
  /** Parse, structure and render findings (references, citations…). */
  diagnostics: LatexDiagnostic[];
  /** Render findings only: what the editor doesn't find by itself. */
  renderDiagnostics: LatexDiagnostic[];
  title: string;
  /** The `images` this document uses, by name. */
  figures: string[];
  /** What \includegraphics asks for and `images` doesn't have, as written. */
  missingFigures: string[];
}

/** `latex-figure-open`: the author double-clicked a figure in the preview. */
export interface LatexFigureOpenDetail {
  /** The figure's name in `images`. */
  name: string;
}

/**
 * How big the preview shows the page; the PDF never changes.
 * 'auto' fits its pane, at most 100%; 'width' fills the pane with the page,
 * 'text' with the text, leaving the margins out of view; a number is a
 * scale from 0.25 to 4, 1 being 100%.
 */
export type LatexZoom = 'auto' | 'width' | 'text' | number;

/** `latex-zoom`: the zoom now set, and the scale it gives. */
export interface LatexZoomDetail {
  zoom: LatexZoom;
  scale: number;
}

export interface LatexPrintJob {
  /** Print this source instead of the current one. */
  source?: string;
  /** The PDF's file name (default: the document's title). */
  title?: string;
}

/** What the preview and the workbench are given, and can do. */
interface DocumentFiles {
  /** .bib sources by name without ".bib", as \bibliography names them. */
  bibFiles: Record<string, string>;
  /**
   * PNG, JPEG, PDF or SVG files by name. Set a new object to change them.
   * \includegraphics{figures/levels} finds "figures/levels.svg".
   */
  images: Record<string, Blob>;
  /** The zoom (default: 'auto'), which the author can change too. */
  zoom: LatexZoom;
  /** Print the document as the preview shows it (Save as PDF). */
  print(job?: LatexPrintJob): Promise<void>;
  /**
   * The files pdflatex needs, by name: main.tex, the .bib files, and the
   * figures used, each SVG with a PNG beside it.
   */
  projectFiles(): Promise<Record<string, Blob>>;
}

/** What the editor and the workbench are given, and can do. */
interface SourceEditing {
  /** The LaTeX source. */
  value: string;
  readOnly: boolean;
  /** The figures offered while typing \includegraphics{…}. */
  figures: HostFigure[];
  /** Resolves once the editor is showing the text. */
  whenLoaded(): Promise<void>;
  /** Insert LaTeX at the cursor, replacing the selection; one undo step. */
  insert(text: string): void;
  /**
   * Insert a figure at the cursor as a standard float, after the paragraph
   * line, list or float the cursor is in; one undo step. Resolves to false
   * if the editor is read-only. Rejects a name LaTeX can't use.
   */
  insertFigure(figure: HostFigure): Promise<boolean>;
}

/** <latex-document>: the preview, which is also what prints. */
export interface LatexDocumentElement extends HTMLElement, DocumentFiles {
  source: string;
  /** Resolves once the preview shows the current source. */
  ready(): Promise<void>;
}

/** <latex-source-editor>: the editor. Fires `latex-change` on every edit. */
export interface LatexSourceEditorElement extends HTMLElement, SourceEditing {
  /** Mark a <latex-document>'s findings here too (from `latex-rendered`). */
  set renderDiagnostics(value: {
    source: string;
    diagnostics: LatexDiagnostic[];
  });
}

/** <latex-workbench>: the editor and the preview, wired together. */
export interface LatexWorkbenchElement
  extends HTMLElement, DocumentFiles, SourceEditing {}

declare global {
  interface HTMLElementTagNameMap {
    'latex-document': LatexDocumentElement;
    'latex-source-editor': LatexSourceEditorElement;
    'latex-workbench': LatexWorkbenchElement;
  }
  interface HTMLElementEventMap {
    /** The author edited the source; the detail is the new text. */
    'latex-change': CustomEvent<string>;
    'latex-rendered': CustomEvent<LatexRenderedDetail>;
    /** The zoom changed: keep it to set it again next time. */
    'latex-zoom': CustomEvent<LatexZoomDetail>;
    'latex-figure-open': CustomEvent<LatexFigureOpenDetail>;
  }
}
