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

/** An edit waiting for the author: `proposeEdit` made it. */
export interface LatexSuggestion {
  id: string;
  /** Where its new text is in the source now, in UTF-16 offsets. */
  start: number;
  end: number;
  /** The line it starts on, from 1. */
  line: number;
  /** What was there before, and what is there now. */
  old: string;
  text: string;
  /** Why, as `proposeEdit` was told. */
  intent: string;
}

/** `latex-suggestions`: one was made, changed, accepted or rejected. */
export interface LatexSuggestionsDetail {
  /** The ones still waiting, in the document's order. */
  suggestions: LatexSuggestion[];
}

/** `latex-diagnostics`: everything found in the source, once it is all in. */
export interface LatexDiagnosticsDetail {
  source: string;
  diagnostics: LatexDiagnostic[];
}

/** `latex-reference`: `addReference` changed `bibFiles`. Save them. */
export interface LatexReferenceDetail {
  key: string;
  /** The .bib file it went in, by its name in `bibFiles`. */
  file: string;
  bibFiles: Record<string, string>;
}

/** What a command's method rejects with. */
export interface LatexCommandError extends Error {
  name: 'LatexCommandError';
  /** Stable; the message says what to do, in English. */
  code:
    | 'unknown-command'
    | 'invalid-arguments'
    | 'not-allowed'
    | 'not-found'
    /** The text changed since it was read. */
    | 'stale'
    | 'refused'
    /** Can't be done now: read-only, or not in the page. */
    | 'unavailable'
    | 'failed';
}

/** A part of the document. */
export interface LatexOutlineNode {
  /** Use it with getNode and in edits, e.g. "label:sec:methods". */
  id: string;
  kind: string;
  /** A section's number as printed. */
  number?: string;
  title?: string;
  environment?: string;
  /** First and last line, from 1. */
  lines: [number, number];
  children?: LatexOutlineNode[];
}

export interface LatexOutline {
  title: string;
  class: string;
  packages: string[];
  /** Of the whole source: the same while the document is. */
  rev: string;
  nodes: LatexOutlineNode[];
}

export interface LatexNode {
  id: string;
  /** Changes when its text does; needed to replace it by id. */
  rev: string;
  kind: string;
  title?: string;
  number?: string;
  lines: [number, number];
  start: number;
  end: number;
  /** Its LaTeX. */
  text: string;
  /** The section it is in. */
  section?: string;
  cites: (
    | { key: string; authors: string; year: string; title: string }
    | { key: string; missing: true }
  )[];
  labels: string[];
  refers_to: string[];
  /** What a section holds. */
  parts?: { id: string; kind: string; title?: string; excerpt: string }[];
}

/** The preview's size; it is the browser that decides the real pages. */
export interface LatexLayout {
  lines: number;
  estimated_pages: number;
}

export interface LatexCheck {
  rev: string;
  /** False: some findings hadn't come in; check again. */
  complete: boolean;
  counts: Record<'error' | 'warning' | 'info' | 'hint', number>;
  /** Worst first. */
  findings: {
    code: string;
    severity: 'error' | 'warning' | 'info' | 'hint';
    message: string;
    line: number;
    start: number;
    end: number;
    text: string;
    fixes?: string[];
  }[];
  /** Findings left out for length. */
  more: number;
  /** How many spelling findings there are. */
  spelling: number;
  undefined_references: string[];
  undefined_citations: string[];
  /** Commands and environments the emulator doesn't typeset. */
  unsupported: string[];
  /** After an edit: what is different on the page. */
  rendered?: {
    changes: {
      change: 'added' | 'removed' | 'changed';
      before?: string;
      after?: string;
    }[];
    more: number;
    before: LatexLayout | null;
    after: LatexLayout | null;
  };
}

export interface LatexEditResult {
  status: 'proposed' | 'applied';
  /** The suggestion's id, when proposed. */
  change_id?: string;
  /** Of the document with the edit in it. */
  check: LatexCheck;
}

export interface LatexAddReferenceResult {
  /** The key to cite it with. */
  key: string;
  /** The .bib file it went in, e.g. "references.bib". */
  file: string;
}

// #region commands: generated by `npm run embed:types`; don't edit.
/** The commands: each rejects with a LatexCommandError when it can't be done. */
export interface LatexCommands {
  /**
   * The document’s structure: sections, and the paragraphs, equations,
   * figures, tables and lists in them, each with an id to use with getNode
   * and in edits, and its lines.
   */
  getOutline(): Promise<LatexOutline>;
  /**
   * One part of the document by its id: its LaTeX, its rev (for replacing
   * it), what it cites (with authors, year and title), its labels and what
   * it refers to; for a section, its parts.
   */
  getNode(args: { id: string }): Promise<LatexNode>;
  /**
   * What is wrong with the document now: errors, warnings and advice with
   * their codes and places, undefined references and citations, and commands
   * the emulator doesn’t support.
   */
  check(args?: {
    /** List the spelling findings too. Without it only their number is given. */
    spelling?: boolean;
  }): Promise<LatexCheck>;
  /**
   * Suggest a change to the document. It shows as a tracked change with your
   * intent, for the author to accept or reject. Returns the checks on the
   * text with it in place, and what changed on the page.
   */
  proposeEdit(args: {
    /**
     * The text to change, exactly as in the document. Quote the least that
     * says what changes. Give this or id.
     */
    quote?: string;
    /** The line the quote starts on, needed when it occurs more than once. */
    line?: number;
    /**
     * A part of the document by its id from getOutline or getNode, e.g.
     * label:sec:methods.
     */
    id?: string;
    /**
     * The part’s rev from getNode, needed to replace it by id: the edit is
     * refused if it has changed since.
     */
    rev?: string;
    /** Replace it (the default), or put the text before or after it. */
    place?: 'replace' | 'before' | 'after';
    /** The LaTeX to put there. Empty deletes what it replaces. */
    replacement: string;
    /** Why, in a sentence. The author sees it with the change. */
    intent: string;
  }): Promise<LatexEditResult>;
  /**
   * Change the document straight away, without waiting for the author (one
   * undo reverts it). Use proposeEdit unless the author asked for the
   * change. Returns the checks on the new text, and what changed on the
   * page.
   */
  applyEdit(args: {
    /**
     * The text to change, exactly as in the document. Quote the least that
     * says what changes. Give this or id.
     */
    quote?: string;
    /** The line the quote starts on, needed when it occurs more than once. */
    line?: number;
    /**
     * A part of the document by its id from getOutline or getNode, e.g.
     * label:sec:methods.
     */
    id?: string;
    /**
     * The part’s rev from getNode, needed to replace it by id: the edit is
     * refused if it has changed since.
     */
    rev?: string;
    /** Replace it (the default), or put the text before or after it. */
    place?: 'replace' | 'before' | 'after';
    /** The LaTeX to put there. Empty deletes what it replaces. */
    replacement: string;
    /** Why, in a sentence. The author sees it with the change. */
    intent: string;
  }): Promise<LatexEditResult>;
  /**
   * Add a BibTeX entry to the document’s .bib file in bibFiles, so that it
   * can be cited. Fires latex-reference, for the host to save it. Refused
   * when its key is already used.
   */
  addReference(args: {
    /** One BibTeX entry, with its key. */
    bibtex: string;
  }): Promise<LatexAddReferenceResult>;
}
// #endregion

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
  /** Everything found in the current source, once it is all in. */
  getDiagnostics(): Promise<LatexDiagnostic[]>;
  /** The suggestions waiting, in the document's order. */
  getSuggestions(): LatexSuggestion[];
  /** Keep a suggestion's text; false if there is no such suggestion. */
  acceptSuggestion(id: string): boolean;
  /** Put back what was there; false if there is none, or it is read-only. */
  rejectSuggestion(id: string): boolean;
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
  extends HTMLElement, DocumentFiles, SourceEditing, LatexCommands {
  /** The same as `value`, as methods. */
  getSource(): string;
  setSource(source: string): void;
}

/** What a workbench in an iframe can be set to. */
export type LatexFrameProperties = Pick<
  LatexWorkbenchElement,
  'value' | 'readOnly' | 'figures' | 'bibFiles' | 'images' | 'zoom'
>;

/** What a workbench in an iframe can be asked: every answer is a Promise. */
type FrameMethods = Pick<
  LatexWorkbenchElement,
  | 'getSource'
  | 'setSource'
  | 'whenLoaded'
  | 'insert'
  | 'insertFigure'
  | 'print'
  | 'projectFiles'
  | 'getDiagnostics'
  | 'getSuggestions'
  | 'acceptSuggestion'
  | 'rejectSuggestion'
>;

/**
 * A <latex-workbench> in an iframe, from `connectFrame`. It fires the
 * workbench's events, and `latex-reloaded` when the iframe loaded again:
 * set its properties again then.
 */
export interface LatexFrame
  extends EventTarget, LatexCommands, Promised<FrameMethods> {
  set(properties: Partial<LatexFrameProperties>): Promise<void>;
  /** Stop listening; calls still waiting reject. */
  close(): void;
}

type Promised<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};

/**
 * In the host page: reach the workbench in this iframe, whose page is at
 * `origin` ("https://latex.example") and calls `serveFrame`. In its own
 * small module, latex-emulator-client.js.
 */
export declare function connectFrame(
  iframe: HTMLIFrameElement,
  origin: string
): Promise<LatexFrame>;

/**
 * In the iframe's page: let the page around it, if it is at one of these
 * origins, drive this workbench. Returns how to stop.
 */
export declare function serveFrame(
  workbench: LatexWorkbenchElement,
  options: { hosts: string[] }
): () => void;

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
    'latex-diagnostics': CustomEvent<LatexDiagnosticsDetail>;
    'latex-suggestions': CustomEvent<LatexSuggestionsDetail>;
    'latex-reference': CustomEvent<LatexReferenceDetail>;
  }
}

/**
 * A paper whose host runs the whole app in an iframe (ADR 0101). The host
 * keeps all of it; the app keeps only the author's chats about it, and what
 * they let the assistant and agents do with it, in their browser.
 */
export interface LatexPaper {
  /**
   * Names the paper, for as long as the host keeps it. No two papers may
   * have the same one: the author's chats and permissions are kept by it.
   */
  id: string;
  /** What to call it until the author renames it. */
  name: string;
  /** The LaTeX source. */
  source: string;
  /** `.bib` sources by name, as `bibFiles` on the elements. */
  bibFiles: Record<string, string>;
  /**
   * Everything else that goes with it: versions, comments, tracked changes,
   * other documents. Keep the text as it is; null when there is nothing.
   */
  workspace: string | null;
  /** The image files the author added, by the SHA-256 that `workspace` uses. */
  images: Record<string, Blob>;
}

/** `latex-paper`: what goes with the text, after a change to any of it. */
export type LatexPaperDetail = Pick<
  LatexPaper,
  'bibFiles' | 'workspace' | 'images'
>;

/** The figures a host supplies to the app, as on the elements. */
export interface LatexHostFigures {
  /** Those to offer the author. */
  figures: HostFigure[];
  /** Their files by name: SVG, PNG, JPEG or PDF. */
  images: Record<string, Blob>;
}

/** What each colour of a {@link LatexTheme} is for. */
export type LatexThemeColor =
  'background' | 'surface' | 'border' | 'text' | 'mutedText' | 'accent';

/** How the app looks in your page. The paper itself stays white. */
export interface LatexTheme {
  /** Light or dark, whatever the author's system is set to. */
  scheme: 'light' | 'dark';
  /** Any CSS colours; the app's own for those left out. */
  colors?: Partial<Record<LatexThemeColor, string>>;
  /** A CSS `font-family` the app's page can use: it has no fonts of yours. */
  fontFamily?: string;
}

/**
 * The whole app in an iframe, from `connectApp`. It fires `latex-change`
 * with the paper's new source, `latex-paper` ({@link LatexPaperDetail}),
 * `latex-figure-open`, and `latex-reloaded`, after which `open` it again.
 */
export interface LatexApp extends EventTarget {
  /** Show this paper, in place of the one that is open. */
  open(paper: LatexPaper): Promise<void>;
  getSource(): Promise<string>;
  /** Replace the paper's text. Comments and tracked changes follow it. */
  setSource(source: string): Promise<void>;
  setFigures(figures: LatexHostFigures): Promise<void>;
  /**
   * Look like this from now on. Call it again when your own theme changes.
   * It rejects a colour that isn't one, and changes nothing.
   */
  setTheme(theme: LatexTheme): Promise<void>;
  /** At the cursor or, before the author has used the editor, at the end. */
  insert(text: string): Promise<void>;
  /** The paper as it is now, with nothing still waiting to be told. */
  flush(): Promise<LatexPaper>;
  /** Stop: the iframe can be removed. */
  close(): void;
}

/** Connect to the app in `iframe`, a page of the host's own origin. */
export declare function connectApp(
  iframe: HTMLIFrameElement,
  origin: string
): Promise<LatexApp>;
