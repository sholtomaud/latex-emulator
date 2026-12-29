/**
 * The notation table (ADR 0051) as an extension: a command that reads the
 * document and answers with the edit to make. Pure.
 */
import { notationTable } from '../../quality/notation-table.ts';
import type { Shipped } from '../controller.ts';
import type { ExtensionDocument } from '../protocol.ts';
import type { CommandAnswer } from '../results.ts';
import { builtinRunner } from './runner.ts';

export function makeTable(document: ExtensionDocument | null): CommandAnswer {
  const say = (message: string): CommandAnswer => ({ message, edits: [] });
  if (!document) return say('No document is open.');
  const { source } = document;
  const table = notationTable(source);
  if (!table)
    return say(
      'The text doesn’t say what any symbol is yet. Write, for example, “where $m$ is the mass”.'
    );
  const { edit, rows, missing } = table;
  if (source.slice(edit.start, edit.end) === edit.text)
    return say('The notation table is up to date.');
  const unexplained = missing.map((m) => `$${m}$`).join(', ');
  return {
    message: `The notation table has ${rows.length} symbol${rows.length === 1 ? '' : 's'}.${missing.length ? ` The text never explains ${unexplained}.` : ''}`,
    edits: [edit],
  };
}

export const NOTATION_TABLE: Shipped = {
  json: {
    id: 'notation-table',
    name: 'Notation table',
    version: '1.0.0',
    api: '1.0',
    publisher: 'LaTeX Emulator',
    description:
      'Lists the symbols the text defines, with their units, in a table before the first section. Your changes to its rows are kept.',
    permissions: { document: 'edit' },
    commands: [
      {
        id: 'insert',
        title: 'Notation table',
        about: 'List the symbols the text defines, before the first section',
        panel: 'checks',
      },
    ],
  },
  code: async () => '',
  builtin: () => builtinRunner({ insert: makeTable }),
};
