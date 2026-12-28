import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { declareCommands, withCommands } from './declare.ts';
import { EMBED_COMMANDS } from './embed-commands.ts';

const API = join(import.meta.dirname, 'api.ts');

test('api.ts has the commands as their schemas are now', async () => {
  const api = readFileSync(API, 'utf8');
  const made = await format(withCommands(api, EMBED_COMMANDS), {
    ...(await resolveConfig(API)),
    parser: 'typescript',
  });
  assert.equal(api, made, 'Run `npm run embed:types`.');
});

test('a schema becomes a method', () => {
  assert.equal(
    declareCommands([
      {
        name: 'get_node',
        description: 'Read one part. Not check. */ End.',
        input: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'From get_node.' },
            tags: {
              type: 'array',
              items: { type: 'string', enum: ['a', 'b'] },
            },
            deep: { type: 'boolean' },
            n: { type: 'integer' },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
    ]).replace(/\s+/g, ' '),
    `/** The commands: each rejects with a LatexCommandError when it can't be done. */ export interface LatexCommands { /** Read one part. Not check. End. */ getNode(args: { /** From getNode. */ id: string; tags?: ("a" | "b")[]; deep?: boolean; n?: number; }): Promise<LatexNode>; }`.replace(
      /\s+/g,
      ' '
    )
  );
});

test('a new command must say what it resolves to', () => {
  assert.throws(
    () =>
      declareCommands([
        {
          name: 'new_one',
          description: '',
          input: {
            type: 'object',
            properties: {},
            additionalProperties: false,
          },
        },
      ]),
    /new_one/
  );
  assert.throws(() => withCommands('nothing', []), /no commands region/);
});
