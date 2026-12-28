import type { ItemDetail, Scope } from './protocol.ts';
import type { ZoteroPort } from './port.ts';
import { validate } from './validate.ts';
import { ITEM_KEY as KEY, ToolError, itemSummary } from './tool-base.ts';
import type { Tool } from './tool-base.ts';
import { LIBRARY_TOOLS } from './library-tools.ts';
import { SOURCE_TOOLS } from './source-tools.ts';
import { ZETTEL_TOOLS } from './zettel-tools.ts';

export { ToolError } from './tool-base.ts';
export type { Tool } from './tool-base.ts';

export const TOOLS: Tool[] = [
  {
    name: 'search_items',
    title: 'Search Zotero',
    description:
      'Search the Zotero library (titles, creators, years, tags) for references. Returns each item’s key, title, creators, year, citation key and a zotero:// link.',
    scope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        include_csl: {
          type: 'boolean',
          description:
            'Also return each item’s CSL-JSON (for making .bib entries). Off by default: it is long.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(port, args) {
      const limit = (args.limit as number | undefined) ?? 20;
      const items = await port.search(args.query as string, limit);
      return {
        items: items.map((item) =>
          args.include_csl
            ? { ...itemSummary(item), csl: item.csl }
            : itemSummary(item)
        ),
      };
    },
  },
  {
    name: 'get_item',
    title: 'Get a Zotero item',
    description:
      'One Zotero item by key: all its fields, tags, attachments and its BibTeX (Better BibTeX’s if installed).',
    scope: 'read',
    inputSchema: {
      type: 'object',
      properties: { key: KEY },
      required: ['key'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(port, args) {
      const key = args.key as string;
      const item = await port.getItem(key);
      if (!item) throw new ToolError(`No item with key ${key}.`);
      const detail: ItemDetail = {
        ...itemSummary(item),
        fields: item.fields,
        tags: item.tags,
        bibtex: await port.bibtex(key),
        attachments: item.attachments,
      };
      return { item: detail };
    },
  },
  ...SOURCE_TOOLS,
  ...ZETTEL_TOOLS,
  ...LIBRARY_TOOLS,
];

export function toolsFor(scopes: readonly Scope[]): Tool[] {
  return TOOLS.filter((t) => scopes.includes(t.scope));
}

/** Check the arguments against the tool's schema, then run it. */
export async function runTool(
  port: ZoteroPort,
  name: string,
  args: unknown,
  by = ''
): Promise<unknown> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new ToolError(`Unknown tool ${name}.`);
  const problems = validate(tool.inputSchema, args);
  if (problems.length)
    throw new ToolError(`Invalid arguments: ${problems.join('; ')}.`);
  return tool.run(port, args as Record<string, unknown>, by);
}
