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

/** The words, and how far along they are (#240). `over`: past a limit. */
export function wordsItem(
  { words, goal }: DocumentStats,
  /** Words in the selected text; null when nothing is selected. */
  selected: number | null
): FooterItem & { over: boolean } {
  const over = goal?.kind === 'limit' && words > goal.words;
  if (selected !== null)
    return {
      text: `${number(selected)} of ${count(words, 'word')} selected`,
      title: 'Words in the selected text, and in the whole text',
      over,
    };
  if (!goal)
    return {
      text: count(words, 'word'),
      title:
        'Words in the text, counted as the submission report counts them: without the preamble, keys and comments. Click to set a goal.',
      over,
    };
  const left = goal.words - words;
  let how = `${count(left, 'word')} to go. Click to change the goal.`;
  if (goal.kind === 'limit')
    how = `${over ? `${count(-left, 'word')} over` : `${count(left, 'word')} left of`} the limit the text states. Click to set a goal.`;
  else if (left <= 0) how = 'The goal is reached. Click to change it.';
  return {
    text: `${number(words)} of ${count(goal.words, 'word')}`,
    title: how,
    over,
  };
}

/** What else the document holds: sections, and the rest if there are any. */
export function countItems(stats: DocumentStats): FooterItem[] {
  const all: (FooterItem | false)[] = [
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
