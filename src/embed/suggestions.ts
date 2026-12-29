/**
 * The edits a host proposed (proposeEdit), as the host and the editor show
 * them. They are the app's tracked changes (ADR 0035); a host has no
 * review margin, so it gets them as data. Pure.
 */
import type { ChangesState } from '../changes/changes-controller.ts';
import { baseText, groupChanges } from '../changes/changes.ts';
import type { LatexSuggestion } from './api.ts';

export const suggestionsIn = ({
  changes,
  source,
}: ChangesState): LatexSuggestion[] =>
  groupChanges(changes).map((g) => {
    const start = g.changes[0].start;
    const end = g.changes.at(-1)!.end;
    const text = source.slice(start, end);
    return {
      id: g.id,
      start,
      end,
      line: source.slice(0, start).split('\n').length,
      old: baseText(
        text,
        g.changes.map((c) => ({
          ...c,
          start: c.start - start,
          end: c.end - start,
        }))
      ),
      text,
      intent: g.note ?? '',
    };
  });

/** The same but for where they are: typing before one moves it. */
export const sameSuggestions = (a: LatexSuggestion[], b: LatexSuggestion[]) =>
  a.length === b.length &&
  a.every(
    (s, i) => s.id === b[i].id && s.old === b[i].old && s.text === b[i].text
  );

/** How the editor marks them. */
export const suggestionMarks = ({ changes, focus }: ChangesState) =>
  changes.map((c) => ({
    start: c.start,
    end: c.end,
    old: c.old,
    author: c.author,
    focused: c.group === focus,
    hover: ['Suggested change.', c.note, c.old && `It was: ${c.old}`]
      .filter(Boolean)
      .join('\n'),
  }));
