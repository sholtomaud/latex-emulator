import type { CommandNode } from '../latex/ast/nodes.ts';
import { headingTitle } from '../latex/sections.ts';
import type { Range } from '../latex/source.ts';

/** A heading of the document (ADR 0095). */
export interface Heading {
  title: string;
  /** The heading itself, `\section{…}`. */
  range: Range;
  /** There is nothing under it, headings deeper than it included. */
  empty: boolean;
}

const LEVELS = ['chapter', 'section', 'subsection', 'subsubsection'];

export const isHeading = (n: CommandNode) => LEVELS.includes(n.name);

/** What can be there without the section being written. */
const NOT_TEXT =
  /\\label\s*\{[^}]*\}|(?<!\\)%[^\n]*|\\(?:bibliography(?:style)?|printbibliography)\s*(?:\[[^\]]*\]|\{[^}]*\})*|\\(?:appendix|clearpage|newpage)\b|\\begin\{thebibliography\}[\s\S]*/g;

/** The headings, in order, of a body that ends at `end`. Pure. */
export const headingsOf = (
  nodes: CommandNode[],
  source: string,
  end: number
): Heading[] =>
  nodes
    .map((n, i) => {
      const level = LEVELS.indexOf(n.name);
      const next = nodes.find(
        (m, j) => j > i && LEVELS.indexOf(m.name) <= level
      );
      return {
        title: headingTitle(n),
        range: n.range,
        empty: !source
          .slice(n.range.end, next?.range.start ?? end)
          .replace(NOT_TEXT, '')
          .trim(),
      };
    })
    .filter((h) => h.title);
