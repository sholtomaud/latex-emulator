import type { Diagnostic } from '../latex/diagnostics.ts';
import { number } from '../submission/finding.ts';
import type { DocumentStats } from './document-stats.ts';

/** One count in the footer under the editor (#230). */
export interface FooterItem {
  text: string;
  /** What it counts, on hover. */
  title: string;
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${number(n)} ${n === 1 ? one : many}`;

/** The document's counts: words and sections, and the rest if there are any. */
export function countItems(
  stats: DocumentStats,
  /** Words in the selected text; null when nothing is selected. */
  selected: number | null
): FooterItem[] {
  const words = count(stats.words, 'word');
  const all: (FooterItem | false)[] = [
    selected === null
      ? {
          text: words,
          title:
            'Words in the text, counted as the submission report counts them: without the preamble, keys and comments',
        }
      : {
          text: `${number(selected)} of ${words}`,
          title: 'Words in the selected text, and in the whole text',
        },
    stats.chapters > 0 && {
      text: count(stats.chapters, 'chapter'),
      title: 'Chapters',
    },
    {
      text: count(stats.sections, 'section'),
      title: `${count(stats.sections, 'section')}, ${count(stats.subsections, 'subsection')}`,
    },
    stats.figures > 0 && {
      text: count(stats.figures, 'figure'),
      title: 'Figures',
    },
    stats.tables > 0 && { text: count(stats.tables, 'table'), title: 'Tables' },
    stats.equations > 0 && {
      text: count(stats.equations, 'equation'),
      title: 'Equations on lines of their own',
    },
    stats.citations > 0 && {
      text: count(stats.citations, 'work cited', 'works cited'),
      title: 'Different works cited in the text',
    },
  ];
  return all.filter((i) => i !== false);
}

/** Errors and warnings, when there are any. Spelling and notes are neither. */
export function problemItems(diagnostics: readonly Diagnostic[]): FooterItem[] {
  return (['error', 'warning'] as const).flatMap((severity) => {
    const n = diagnostics.filter((d) => d.severity === severity).length;
    return n
      ? [
          {
            text: count(n, severity),
            title: `${count(n, severity)}, underlined in the text`,
          },
        ]
      : [];
  });
}
