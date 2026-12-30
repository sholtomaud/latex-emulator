/**
 * The last commands used, for the top of the command list (#228, ADR 0082).
 * More are kept than shown: one that can't be used now gives its place to
 * the next. Pure: palette-service.ts stores them.
 */
import type { ListedCommand } from './ui-commands.ts';

const SHOWN = 3;
const KEPT = 10;

/** The ids with this one first. */
export const addRecent = (ids: readonly string[], id: string): string[] =>
  [id, ...ids.filter((x) => x !== id)].slice(0, KEPT);

/** What was stored, or nothing if it can't be read. */
export function parseRecent(stored: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(stored ?? '');
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The last commands used, newest first, and all the others. */
export function splitRecent(
  commands: ListedCommand[],
  ids: readonly string[]
): { recent: ListedCommand[]; rest: ListedCommand[] } {
  const recent = ids
    .flatMap((id) => commands.find((c) => c.id === id) ?? [])
    .slice(0, SHOWN);
  return { recent, rest: commands.filter((c) => !recent.includes(c)) };
}
