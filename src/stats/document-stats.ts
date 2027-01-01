import type { CommandNode, Node } from '../latex/ast/nodes.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { CITE_COMMANDS } from '../latex/commands/registry.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import { wordGoal } from './goal.ts';
import type { WordGoal } from './goal.ts';
import { headingsOf, isHeading } from './headings.ts';
import type { Heading } from './headings.ts';
import { countWords, textOf } from '../submission/text.ts';

/** What a document holds, for the footer under the editor (#230). */
export interface DocumentStats {
  /** Of the body, counted as the submission report counts them (ADR 0047). */
  words: number;
  chapters: number;
  sections: number;
  /** \subsection and \subsubsection. */
  subsections: number;
  figures: number;
  tables: number;
  /** Displays: an align with three lines is one. */
  equations: number;
  /** Works cited, each once. */
  citations: number;
  /** How many words it should have (#240). */
  goal: WordGoal | null;
  headings: Heading[];
}

/** Of a whole document, or of any piece of one. Pure. */
export function documentStats(source: string): DocumentStats {
  const { root } = parse(source);
  const { body } = analyzeDocument(root);
  const stats: DocumentStats = {
    words: countWords(textOf(body)),
    chapters: 0,
    sections: 0,
    subsections: 0,
    figures: 0,
    tables: 0,
    equations: 0,
    citations: 0,
    goal: wordGoal(source, root),
    headings: [],
  };
  const headings: CommandNode[] = [];
  const cited = new Set<string>();
  const walk = (nodes: Node[]) => {
    for (const n of nodes)
      switch (n.kind) {
        case 'math':
          if (n.display) stats.equations++;
          break;
        case 'group':
          walk(n.children);
          break;
        case 'environment':
          if (n.mathMode) {
            if (n.name !== 'math') stats.equations++;
            break;
          }
          if (/^(teaser)?figure\*?$/.test(n.name)) stats.figures++;
          else if (/^table\*?$/.test(n.name)) stats.tables++;
          walk(n.children);
          break;
        case 'command':
          if (isHeading(n)) headings.push(n);
          if (n.name === 'chapter') stats.chapters++;
          else if (n.name === 'section') stats.sections++;
          else if (/^(sub)+section$/.test(n.name)) stats.subsections++;
          else if (CITE_COMMANDS.has(n.name)) {
            const keys = n.args.find((a) => !a.optional)?.children ?? [];
            for (const key of keyText(keys).split(','))
              if (key.trim()) cited.add(key.trim());
          }
          for (const a of n.args) walk(a.children);
      }
  };
  walk(body);
  stats.citations = cited.size;
  stats.headings = headingsOf(
    headings,
    source,
    body.at(-1)?.range.end ?? source.length
  );
  return stats;
}
