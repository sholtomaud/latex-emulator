/**
 * Write the commands' methods into src/embed/api.ts, the embeddable
 * components' type declarations, from the commands' schemas:
 *   npm run embed:types
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { withCommands } from '../src/embed/declare.ts';
import { EMBED_COMMANDS } from '../src/embed/embed-commands.ts';

const file = join(import.meta.dirname, '../src/embed/api.ts');
const made = withCommands(readFileSync(file, 'utf8'), EMBED_COMMANDS);
writeFileSync(
  file,
  await format(made, { ...(await resolveConfig(file)), parser: 'typescript' })
);
