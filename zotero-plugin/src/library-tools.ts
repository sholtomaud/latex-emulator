/**
 * Tools that work on the library itself (ADR 0024 §8). A change to what is
 * already there is only ever suggested (`suggest`); the user accepts or
 * rejects it in the app. Notes (`write-notes`), tags, collections and new
 * items (`write-items`) are added at once, because adding loses nothing.
 * What an agent adds is tagged added-by-ai. Nothing is deleted: merging
 * moves duplicates to Zotero's trash.
 */
import { parseReferenceInput } from '../../src/references/input.ts';
import type { PortItem, ZoteroPort } from './port.ts';
import { AGENT_TAG } from './protocol.ts';
import type { Suggestion } from './protocol.ts';
import { ITEM_KEY, ToolError, itemSummary, serial } from './tool-base.ts';
import type { Tool } from './tool-base.ts';
import type { Schema } from './validate.ts';
import { escape, paragraphs } from './zettel-note.ts';

const REASON: Schema = {
  type: 'string',
  minLength: 1,
  maxLength: 500,
  description: 'Why, and how you know, for the user.',
};
const TAGS: Schema = {
  type: 'array',
  items: { type: 'string', minLength: 1, maxLength: 100 },
};
const COLLECTION: Schema = {
  type: 'string',
  minLength: 1,
  maxLength: 200,
  description:
    'A collection’s name, or its key if several have that name. Made if missing.',
};
/** More than anyone will read; an agent is told to wait. */
const MAX_WAITING = 200;

async function itemOf(port: ZoteroPort, key: string): Promise<PortItem> {
  const item = await port.getItem(key);
  if (!item) throw new ToolError(`No item ${key}.`);
  return item;
}

let count = 0;
type Detail = Suggestion extends infer S
  ? S extends Suggestion
    ? Omit<S, 'id' | 'by' | 'at' | 'title'>
    : never
  : never;

function suggest(port: ZoteroPort, by: string, item: PortItem, made: Detail) {
  const waiting = port.suggestions();
  const same = waiting.find(
    (s) =>
      s.kind === made.kind &&
      s.key === made.key &&
      JSON.stringify(s.kind === 'fix' ? s.changes : s.duplicates) ===
        JSON.stringify(made.kind === 'fix' ? made.changes : made.duplicates)
  );
  if (same) return { suggestion: same.id, status: 'already waiting' };
  if (waiting.length >= MAX_WAITING)
    throw new ToolError(
      `${MAX_WAITING} suggestions are waiting for the user already. Ask them to look at those first.`
    );
  const at = Date.now();
  const id = `${at}-${++count}`;
  port.saveSuggestions([
    ...waiting,
    { ...made, id, by, at, title: item.fields.title ?? '' },
  ]);
  return { suggestion: id, status: 'waiting for the user' };
}

/** The collection of that key or name, if there is one. */
async function findCollection(
  port: ZoteroPort,
  wanted: string
): Promise<string | null> {
  const all = await port.collections();
  const byKey = all.find((c) => c.key === wanted);
  if (byKey) return byKey.key;
  const named = all.filter((c) => c.name === wanted);
  const top = named.filter((c) => !c.parent);
  if (top.length === 1) return top[0].key;
  if (named.length === 1) return named[0].key;
  if (named.length > 1)
    throw new ToolError(
      `Several collections are called ${wanted}. Give a key instead: ${named.map((c) => c.key).join(', ')}.`
    );
  return null;
}

/** Add what is new, or find what is there; then tag and file it. */
async function add(
  port: ZoteroPort,
  doi: string | null,
  make: (tags: string[]) => Promise<string | null>,
  tags: string[],
  collection: string | undefined
): Promise<{ key: string; existed: boolean } | null> {
  const there = doi ? await port.findByDoi(doi) : null;
  // First: a name that fits several collections adds nothing.
  const into = collection ? await findCollection(port, collection) : null;
  const key = there?.key ?? (await make(tags));
  if (!key) return null;
  if (collection)
    await port.addToCollection(
      into ?? (await port.createCollection(collection)),
      [key]
    );
  return { key, existed: there !== null };
}

/**
 * The user adds an item from the app (ADD_ITEM_METHOD), not an agent, so
 * it isn't tagged as an agent's.
 */
export function addItem(
  port: ZoteroPort,
  { csl, tags, collection }: Record<string, unknown>
) {
  if (typeof csl !== 'object' || csl === null || Array.isArray(csl))
    throw new ToolError('Give the item as CSL-JSON.');
  const record = csl as Record<string, unknown>;
  if (typeof record.title !== 'string' || !record.title.trim())
    throw new ToolError('The item has no title.');
  return serial(
    async () =>
      (await add(
        port,
        typeof record.DOI === 'string' ? doiOf(record.DOI) : null,
        (t) => port.addFromCsl(record, t),
        Array.isArray(tags) ? tags.map(String) : [],
        typeof collection === 'string' && collection.trim()
          ? collection.trim().slice(0, 200)
          : undefined
      ))!
  );
}

/** The user accepted or rejected a suggestion (DECIDE_METHOD). */
export function decide(port: ZoteroPort, id: string, accept: boolean) {
  return serial(async () => {
    const s = port.suggestions().find((x) => x.id === id);
    if (!s) throw new ToolError('That suggestion is no longer waiting.');
    if (accept) {
      const item = await itemOf(port, s.key);
      if (s.kind === 'fix') {
        for (const { field, from } of s.changes)
          if ((item.fields[field] ?? '') !== from)
            throw new ToolError(
              `The ${field} has changed since this was suggested. Reject it, and ask again if it is still wrong.`
            );
        await port.setFields(
          s.key,
          Object.fromEntries(s.changes.map((c) => [c.field, c.to]))
        );
      } else {
        for (const d of s.duplicates) await itemOf(port, d.key);
        await port.merge(
          s.key,
          s.duplicates.map((d) => d.key)
        );
      }
    }
    const suggestions = port.suggestions().filter((x) => x.id !== id);
    port.saveSuggestions(suggestions);
    return { suggestions };
  });
}

function doiOf(text: string): string | null {
  const parsed = parseReferenceInput(text);
  return parsed.kind === 'doi' ? parsed.doi : null;
}

const read = { readOnlyHint: true };
const write = { readOnlyHint: false };

export const LIBRARY_TOOLS: Tool[] = [
  {
    name: 'suggest_fix',
    title: 'Suggest a fix to an item',
    description:
      'Suggest corrections to an item’s fields, such as a missing DOI, a wrong date or a title’s capitals. The user sees the old and new values and accepts or rejects them; nothing changes before that. Check the facts with a source first (get_fulltext, verify_doi), and say in the reason how you know. Field names are Zotero’s, as get_item gives them (title, date, DOI, publicationTitle, volume, issue, pages, publisher, url, …).',
    scope: 'suggest',
    inputSchema: {
      type: 'object',
      properties: {
        key: ITEM_KEY,
        changes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              field: { type: 'string', pattern: '^[A-Za-z]{1,40}$' },
              value: {
                type: 'string',
                maxLength: 10000,
                description: 'The whole new value. Empty clears the field.',
              },
            },
            required: ['field', 'value'],
            additionalProperties: false,
          },
        },
        reason: REASON,
      },
      required: ['key', 'changes', 'reason'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args, by) =>
      serial(async () => {
        const item = await itemOf(port, args.key as string);
        const asked = args.changes as { field: string; value: string }[];
        for (const { field } of asked)
          if (!(await port.hasField(item.key, field)))
            throw new ToolError(`A ${item.itemType} has no field ${field}.`);
        const changes = asked
          .map(({ field, value }) => ({
            field,
            from: item.fields[field] ?? '',
            to: value.trim(),
          }))
          .filter((c) => c.from !== c.to);
        if (!changes.length)
          throw new ToolError('The item already says that: nothing to change.');
        return suggest(port, by, item, {
          kind: 'fix',
          key: item.key,
          reason: args.reason as string,
          changes,
        });
      }),
  },
  {
    name: 'suggest_merge',
    title: 'Suggest merging duplicates',
    description:
      'Suggest that items are the same work. If the user accepts, Zotero merges them into the one to keep, with their notes, attachments, tags and collections, and moves the others to its trash. Compare them with get_item first.',
    scope: 'suggest',
    inputSchema: {
      type: 'object',
      properties: {
        keep: ITEM_KEY,
        duplicates: { type: 'array', items: ITEM_KEY },
        reason: REASON,
      },
      required: ['keep', 'duplicates', 'reason'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args, by) =>
      serial(async () => {
        const keep = await itemOf(port, args.keep as string);
        const duplicates = [];
        for (const key of new Set(args.duplicates as string[])) {
          const d = await itemOf(port, key);
          if (key === keep.key)
            throw new ToolError('An item can’t be its own duplicate.');
          if (d.itemType !== keep.itemType)
            throw new ToolError(
              `Zotero merges items of one type only: ${keep.key} is a ${keep.itemType}, ${key} a ${d.itemType}.`
            );
          duplicates.push({ key, title: d.fields.title ?? '' });
        }
        if (!duplicates.length) throw new ToolError('Give the duplicates.');
        return suggest(port, by, keep, {
          kind: 'merge',
          key: keep.key,
          reason: args.reason as string,
          duplicates,
        });
      }),
  },
  {
    name: 'note_add',
    title: 'Add a note to an item',
    description:
      'A new note under an item, or a reply to one of the user’s annotations (its key from get_annotations): the note quotes it and links to its place. The user’s own words are never changed. Tagged added-by-ai.',
    scope: 'write-notes',
    inputSchema: {
      type: 'object',
      properties: {
        key: ITEM_KEY,
        annotation: ITEM_KEY,
        text: {
          type: 'string',
          minLength: 1,
          maxLength: 20000,
          description: 'Plain text, a blank line between paragraphs.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args, by) =>
      serial(async () => {
        const reply = args.annotation as string | undefined;
        const mark = reply ? await port.annotation(reply) : null;
        if (reply && !mark) throw new ToolError(`No annotation ${reply}.`);
        const key = (args.key as string | undefined) ?? mark?.item;
        if (!key)
          throw new ToolError('Give an item’s key, or an annotation’s.');
        if (mark && mark.item !== key)
          throw new ToolError(`Annotation ${reply} isn’t in item ${key}.`);
        await itemOf(port, key);
        const text = (args.text as string).trim();
        if (!text) throw new ToolError('The note is empty.');
        const html = [
          `<h1>${escape(`${mark ? 'Reply' : 'Note'} by ${by || 'an agent'}`)}</h1>`,
          ...(mark
            ? [
                `<blockquote>${paragraphs([mark.text, mark.comment].filter(Boolean).join('\n\n')).join('')}</blockquote>`,
                `<p><a href="zotero://open-pdf/library/items/${mark.attachment}?annotation=${mark.key}">${escape(mark.pageLabel ? `The annotation, p. ${mark.pageLabel}` : 'The annotation')}</a></p>`,
              ]
            : []),
          ...paragraphs(text),
        ].join('\n');
        return {
          note: await port.addChildNote(key, html, [AGENT_TAG]),
          item: key,
        };
      }),
  },
  {
    name: 'item_tag',
    title: 'Tag items',
    description:
      'Add tags to items. Look at the tags other items have (search_items, get_item) and use those where they fit.',
    scope: 'write-items',
    inputSchema: {
      type: 'object',
      properties: { keys: { type: 'array', items: ITEM_KEY }, tags: TAGS },
      required: ['keys', 'tags'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args) =>
      serial(async () => {
        const keys = args.keys as string[];
        const tags = args.tags as string[];
        if (!keys.length || !tags.length)
          throw new ToolError('Give items and tags.');
        for (const key of keys) await itemOf(port, key);
        for (const key of keys) await port.tagItem(key, tags);
        return { tagged: keys, tags };
      }),
  },
  {
    name: 'collections_list',
    title: 'List collections',
    description:
      'The library’s collections: each one’s key, name and parent’s key.',
    scope: 'read',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: read,
    run: async (port) => ({ collections: await port.collections() }),
  },
  {
    name: 'collection_add',
    title: 'Add items to a collection',
    description:
      'Put items in a collection too; they stay wherever else they are.',
    scope: 'write-items',
    inputSchema: {
      type: 'object',
      properties: {
        collection: COLLECTION,
        keys: { type: 'array', items: ITEM_KEY },
      },
      required: ['collection', 'keys'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args) =>
      serial(async () => {
        const keys = args.keys as string[];
        if (!keys.length) throw new ToolError('Give the items to add.');
        for (const key of keys) await itemOf(port, key);
        const wanted = args.collection as string;
        const collection =
          (await findCollection(port, wanted)) ??
          (await port.createCollection(wanted));
        await port.addToCollection(collection, keys);
        return { collection, added: keys };
      }),
  },
  {
    name: 'item_add',
    title: 'Add an item',
    description:
      'Add a work to the library by its DOI, ISBN, arXiv ID or PubMed ID. Zotero looks its details up, so they are the publisher’s and not yours. If the DOI is there already, that item is returned instead. Tagged added-by-ai.',
    scope: 'write-items',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', minLength: 1, maxLength: 300 },
        tags: TAGS,
        collection: COLLECTION,
      },
      required: ['identifier'],
      additionalProperties: false,
    },
    annotations: write,
    run: (port, args) =>
      serial(async () => {
        const identifier = (args.identifier as string).trim();
        const made = await add(
          port,
          doiOf(identifier),
          (tags) => port.addByIdentifier(identifier, tags),
          [...((args.tags as string[] | undefined) ?? []), AGENT_TAG],
          args.collection as string | undefined
        );
        if (!made)
          throw new ToolError(
            `Zotero found nothing for ${identifier}. Check it, or try another identifier.`
          );
        return {
          item: itemSummary(await itemOf(port, made.key)),
          existed: made.existed,
        };
      }),
  },
];
