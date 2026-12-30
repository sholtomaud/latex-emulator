/**
 * An extension calling the app's commands (ADR 0053, ADR 0069): the same
 * ones the assistant and agents use, with the permissions the author agreed
 * to. Pure: the host is passed in.
 */
import { allows, runCommand } from '../commands/command.ts';
import type { Command, CommandResult } from '../commands/command.ts';
import { COMMANDS } from '../commands/commands.ts';
import type { CommandHost } from '../commands/host.ts';
import type { ExtensionManifest } from './manifest.ts';

/** They send what they are given to another site; extensions reach none. */
const OUTBOUND = new Set(['verify_doi', 'add_reference', 'item_add']);

/** What an extension may call. */
export const extensionCommands = (m: ExtensionManifest): Command[] =>
  COMMANDS.filter(
    (c) => !OUTBOUND.has(c.name) && allows(m.permissions[c.on], c.access)
  );

export interface CallerDeps {
  host: CommandHost;
  openDocumentId(): string | null;
  /** It is still on. */
  active(id: string): boolean;
}

/**
 * Run a command for an extension. As for an agent, asked again at each
 * step: the author may open another document or switch it off meanwhile.
 */
export function callFor(
  m: ExtensionManifest,
  name: string,
  args: unknown,
  { host, openDocumentId, active }: CallerDeps
): Promise<CommandResult> {
  const documentId = openDocumentId();
  const still = () => active(m.id) && openDocumentId() === documentId;
  return runCommand(
    COMMANDS.filter((c) => !OUTBOUND.has(c.name)),
    {
      ...host,
      document: () => (still() ? host.document() : null),
      suggest: (e, by) => (still() ? host.suggest(e, by) : null),
      edit: (e, by) => still() && host.edit(e, by),
    },
    {
      name: m.name,
      ...(active(m.id) ? m.permissions : { document: 'none', library: 'none' }),
      denied: 'This extension has no permission to read the document.',
    },
    name,
    args
  );
}
