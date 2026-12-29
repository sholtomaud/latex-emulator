import type { TextEdit } from '../../changes/changes.ts';
import type {
  CommandNode,
  EnvironmentNode,
  Node,
} from '../../latex/ast/nodes.ts';
import { keyText } from '../../latex/ast/to-latex.ts';
import { classLayout } from '../../latex/classes/layout.ts';
import { packageOptions } from '../../latex/document/structure.ts';
import type { Range } from '../../latex/source.ts';
import type { Severity } from '../../submission/finding.ts';

/**
 * A title page apart from any class (ADR 0048): each class's module reads
 * its own into this and writes it back out. What it holds is LaTeX. Pure.
 */
export interface Author {
  name: string;
  addresses: string[];
  emails: string[];
  urls: string[];
  notes: string[];
  /** The note that says this is the corresponding author. */
  corresponding: string | null;
}

export interface Front {
  title: string | null;
  titleNotes: string[];
  authors: Author[];
  abstract: string | null;
  keywords: string[];
  /** The body of the highlights environment. */
  highlights: string | null;
  /** Front matter other classes have no place for. */
  rest: { name: string; text: string }[];
  /** Where the title page is printed, to put the new one. */
  at: Range | null;
}

/** One class's way of writing a paper. */
export interface ClassFormat {
  /** The name in \documentclass. */
  class: string;
  /** A conference's: the style file that makes article its format. */
  style?: RegExp;
  /** The options its style file is loaded with, for a paper under review. */
  styleOptions?: string;
  /** Class options to give the document, from the ones it may keep. */
  options(kept: string[], authorYear: boolean): string[];
  /**
   * natbib: the class loads it, the document may load it, or the document
   * must ask it for numbers.
   */
  natbib: 'class' | 'package' | 'numbers';
  /**
   * The bibliography style, given the document's own; null when the format
   * chooses one itself, and BibTeX would stop at a second.
   */
  bibliographyStyle(
    old: string,
    authorYear: boolean,
    natbib: boolean
  ): string | null;
  /** Take the title page out of the document. */
  read(doc: Doc): Front;
  /** Lines for the preamble, and what stands where the title is printed. */
  write(front: Front, doc: Doc): { preamble: string[]; body: string };
  /** What else must change when a document leaves the class, or joins it. */
  leave?(doc: Doc): void;
  join?(doc: Doc): void;
}

/** The document being switched, and the edits so far. */
export interface Doc {
  source: string;
  /** The preamble and the document environment. */
  top: Node[];
  document: EnvironmentNode;
  /** The class it is going to. */
  to: string;
  edit: Editor;
  note(severity: Severity, code: string, message: string): void;
  /** A list of nodes as it is written. */
  src(nodes: Node[]): string;
  /** Commands of this name in the preamble or the body, not inside others. */
  commands(name: string): CommandNode[];
}

export const newAuthor = (name: string): Author => ({
  name,
  addresses: [],
  emails: [],
  urls: [],
  notes: [],
  corresponding: null,
});

export const emptyFront = (): Front => ({
  title: null,
  titleNotes: [],
  authors: [],
  abstract: null,
  keywords: [],
  highlights: null,
  rest: [],
  at: null,
});

export const mandatory = (c: CommandNode) =>
  c.args.find((a) => !a.optional)?.children ?? [];
export const optional = (c: CommandNode) =>
  c.args.find((a) => a.optional)?.children ?? [];
export const list = (nodes: Node[]) =>
  keyText(nodes)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** The nodes between commands of this name, \And and \AND for \and. */
export function split(nodes: Node[], command: string): Node[][] {
  const parts: Node[][] = [[]];
  for (const n of nodes)
    if (n.kind === 'command' && n.name.toLowerCase() === command)
      parts.push([]);
    else parts.at(-1)!.push(n);
  return parts;
}

export const environment = (nodes: Node[], name: string) =>
  nodes.find(
    (n): n is EnvironmentNode => n.kind === 'environment' && n.name === name
  );

/** Nodes as they are written, without the commands `take` accepts. */
export function without(
  doc: Doc,
  nodes: Node[],
  take: (c: CommandNode) => boolean
): string {
  let kept = '';
  for (const n of nodes)
    if (!(n.kind === 'command' && take(n)))
      kept += doc.source.slice(n.range.start, n.range.end);
  return kept.trim();
}

export function withoutThanks(
  doc: Doc,
  nodes: Node[]
): { kept: string; thanks: string[] } {
  const thanks: string[] = [];
  const kept = without(doc, nodes, (c) => {
    if (c.name !== 'thanks') return false;
    thanks.push(doc.src(mandatory(c)));
    return true;
  });
  return { kept, thanks };
}

/** Sort an author's notes: the first about correspondence is that one. */
export function addNotes(author: Author, thanks: string[]) {
  for (const t of thanks)
    if (/correspond/i.test(t) && author.corresponding === null)
      author.corresponding = t;
    else author.notes.push(t);
}

export const notesOf = (a: Author) => [
  ...(a.corresponding === null ? [] : [a.corresponding]),
  ...a.notes,
];

export const thanksOf = (text: string) => `\\thanks{${text}}`;

/** What \url needs, when the title page has one and nothing loads it. */
export const urlPackage = (front: Front, doc: Doc): string[] =>
  front.authors.some((a) => a.urls.length) &&
  packageOptions(doc.top, 'url') === null &&
  packageOptions(doc.top, 'hyperref') === null
    ? ['\\usepackage{url}']
    : [];

/** Where amsthm goes: before what it changes, the document's \newtheorem's. */
export const theoremsAt = (doc: Doc): number =>
  Math.min(
    doc.document.range.start,
    ...doc.commands('newtheorem').map((c) => c.range.start)
  );

/** The theorems a class has without \\newtheorem. */
export const theoremsOf = (name: string) =>
  classLayout({ name, options: [] }).theorems ?? {};

/** Lines joined by \\, which takes a [ or * after it for its argument. */
export const joinLines = (lines: string[]) =>
  lines.reduce(
    (all, line) => `${all}\\\\${/^[[*]/.test(line) ? '{}' : ''} ${line}`
  );

/** Keep what the new class has no place for, as comments. */
export function comments(front: Front, doc: Doc, cls: string): string[] {
  return front.rest.map(({ name, text }) => {
    doc.note(
      'warning',
      'front-matter',
      `${cls} has no place for ${name}, so it was kept as a comment after the title page.`
    );
    return text.replace(/^/gm, '% ');
  });
}

/** Collects edits that don't overlap, tidying the lines a cut leaves. */
export class Editor {
  source: string;
  edits: TextEdit[] = [];

  constructor(source: string) {
    this.source = source;
  }

  replace(range: Range, text: string) {
    this.edits.push({ start: range.start, end: range.end, text });
  }

  insert(at: number, text: string) {
    this.edits.push({ start: at, end: at, text });
  }

  /** Remove a range, with its line if nothing else is on it. */
  cut({ start, end }: Range) {
    const before = /(^|\n)[ \t]*$/.exec(this.source.slice(0, start));
    const after = /^[ \t]*(\n|$)/.exec(this.source.slice(end));
    if (before && after) {
      const from = before.index + before[1].length;
      let to = end + after[0].length;
      // One blank line is enough where there were two.
      if (/(^|\n)[ \t]*\n$/.test(this.source.slice(0, from)))
        to += /^([ \t]*\n)*/.exec(this.source.slice(to))![0].length;
      this.edits.push({ start: from, end: to, text: '' });
    } else this.edits.push({ start, end, text: '' });
  }

  /** In order; edits that touch become one. */
  done(): TextEdit[] {
    const sorted = this.edits.toSorted(
      (a, b) => a.start - b.start || a.end - b.end
    );
    const out: TextEdit[] = [];
    for (const e of sorted) {
      const last = out.at(-1);
      if (last && e.start <= last.end) {
        last.end = Math.max(last.end, e.end);
        last.text += e.text;
      } else out.push({ ...e });
    }
    return out;
  }
}
