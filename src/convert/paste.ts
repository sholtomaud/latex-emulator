import { htmlOrigin, htmlToLatex } from './html.ts';
import type { HtmlNode } from './html.ts';
import { looksLikeMarkdown, markdownToLatex } from './markdown.ts';

/**
 * What a paste into the editor becomes (ADR 0030): rich text from Word,
 * Google Docs or a web page, or Markdown (often a chatbot's answer), is
 * converted to LaTeX; anything else is pasted as it is. The editor pastes
 * the plain text first, so one undo brings it back.
 */

export interface PasteInput {
  /** The clipboard's types (DataTransfer.types). */
  types: readonly string[];
  text: string;
  /** text/html, if there is any, and its parsed tree. */
  html?: string;
  tree?: HtmlNode;
}

export interface PasteResult {
  latex: string;
  /** "Word", "Google Docs", "Markdown", "the copied page". */
  from: string;
}

/** LaTeX source copied from anywhere: paste it as it is. */
const LATEX_SOURCE =
  /\\(documentclass|usepackage|section|subsection|chapter|item\b|begin\{)/;

export function convertPaste(input: PasteInput): PasteResult | null {
  // Monaco's own copy carries this type: text moved within the editor.
  if (input.types.includes('vscode-editor-data')) return null;
  if (looksLikeMarkdown(input.text))
    return { latex: markdownToLatex(input.text), from: 'Markdown' };
  if (!input.tree || !input.html || LATEX_SOURCE.test(input.text)) return null;
  const latex = htmlToLatex(input.tree);
  if (!latex || latex === input.text.trim()) return null;
  return { latex, from: htmlOrigin(input.html) };
}
