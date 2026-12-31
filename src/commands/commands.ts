/** Every command there is (ADR 0053), in the order they are listed. */
import type { Command } from './command.ts';
import { COMMENT_COMMANDS } from './comment-commands.ts';
import { DOCUMENT_COMMANDS, VERSION_COMMANDS } from './document-commands.ts';
import { PLAN_COMMANDS } from './plan-commands.ts';
import { REFERENCE_COMMANDS, ZOTERO_COMMANDS } from './reference-commands.ts';

export const COMMANDS: readonly Command[] = [
  ...DOCUMENT_COMMANDS,
  ...VERSION_COMMANDS,
  ...COMMENT_COMMANDS,
  ...PLAN_COMMANDS,
  ...REFERENCE_COMMANDS,
  ...ZOTERO_COMMANDS,
];
