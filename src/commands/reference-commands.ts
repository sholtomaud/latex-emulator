/** The references library, and Zotero through our plugin, as commands. Pure. */
import { TOOLS as PLUGIN_TOOLS } from '../../zotero-plugin/src/tools.ts';
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { plain } from '../references/cite-index.ts';
import { CommandError, command } from './command.ts';
import type { Command } from './command.ts';
import { findDuplicates } from '../references/duplicates.ts';
import { openDocument } from './document-commands.ts';

const DOI = {
  type: 'string',
  minLength: 1,
  maxLength: 500,
  description: 'A DOI, a doi.org or publisher link, or an arXiv ID or link.',
} as const;

export const REFERENCE_COMMANDS = [
  command({
    name: 'references_search',
    title: 'Search the references',
    description:
      'Search the author’s references library by author, title words, year or key. Returns the citation keys that can be cited now.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1, maxLength: 200 } },
      required: ['query'],
      additionalProperties: false,
    },
    async run(host, { query }) {
      openDocument(host);
      const references = host.citations.search(query);
      return references.length
        ? {
            references: references.map(({ key, authors, year, title }) => ({
              key,
              authors,
              year,
              title,
            })),
          }
        : 'Nothing in the references library matches. Try search_items to look in Zotero.';
    },
  }),
  command({
    name: 'lookup_citation',
    title: 'Look up a citation key',
    description:
      'What a citation key stands for: its entry in the references library with every field, or whether Zotero has it, and the closest references when neither does.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: { key: { type: 'string', minLength: 1, maxLength: 200 } },
      required: ['key'],
      additionalProperties: false,
    },
    async run(host, { key }) {
      openDocument(host);
      for (const [file, source] of Object.entries(host.bibFiles())) {
        const e = parseBibCached(source).entries.find(
          (x) => x.key.toLowerCase() === key.toLowerCase()
        );
        if (e)
          return {
            state: 'library',
            key: e.key,
            file: `${file}.bib`,
            type: e.type,
            fields: Object.fromEntries(e.fields),
          };
      }
      const c = await host.citations.check(key);
      return {
        state: c.state,
        key,
        ...(c.item
          ? {
              authors: c.item.authors,
              year: c.item.year,
              title: c.item.title,
            }
          : {}),
        closest: c.candidates.map(({ key: k, authors, year, title }) => ({
          key: k,
          authors,
          year,
          title,
        })),
      };
    },
  }),
  command({
    name: 'references_duplicates',
    title: 'Find duplicate references',
    description:
      'The works that a .bib file of the author’s references library has more than once: the key that would stay (the one the document cites most) and the others. Use references_merge to make one entry of each.',
    on: 'document',
    access: 'read',
    input: { type: 'object', properties: {}, additionalProperties: false },
    async run(host) {
      const { source } = openDocument(host);
      const found = Object.entries(host.bibFiles()).flatMap(([file, text]) =>
        findDuplicates(text, source).map(({ keep, drop }) => ({
          file: `${file}.bib`,
          title: plain(keep.fields.get('title') ?? ''),
          keep: keep.key,
          drop: drop.map((e) => e.key),
        }))
      );
      return found.length
        ? { duplicates: found }
        : 'No .bib file has a work twice. If the author means two entries this doesn’t list, references_merge takes their keys.';
    },
  }),
  command({
    name: 'references_merge',
    title: 'Merge duplicate references',
    description:
      'Make one entry of duplicates in the author’s references library, when the author asks: all that references_duplicates lists, or only the two entries given as keep and drop. The entry that stays gains the fields it lacked. The others’ keys go on working, and the document’s citations of them get a suggested change to the key that stays. The author can undo it in References.',
    on: 'document',
    access: 'edit',
    input: {
      type: 'object',
      properties: {
        keep: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'The key that stays. Give drop too, or neither.',
        },
        drop: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description: 'The key of the same work’s other entry.',
        },
      },
      additionalProperties: false,
    },
    async run(host, { keep, drop }, caller) {
      openDocument(host);
      if (!keep !== !drop)
        throw new CommandError(
          'invalid-arguments',
          'Give both keep and drop, or neither.'
        );
      const done = await host.mergeReferences(
        keep && drop ? { keep, drop } : null,
        caller.name
      );
      if (typeof done === 'string') throw new CommandError('refused', done);
      return {
        merged: done.merged,
        citations_to_update: done.citations,
      };
    },
  }),
  command({
    name: 'recall_papers',
    title: 'Search inside the author’s papers',
    description:
      'Find passages in the author’s own papers (the references library: full texts where the author has them, else abstracts) that bear on a question or claim. Each comes with the key to cite and its page. Quote or paraphrase only what a passage says.',
    // The author's papers, as get_fulltext reads them: not the document.
    on: 'library',
    access: 'read',
    input: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
          description: 'The question or claim, in a few words or a sentence.',
        },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    async run(host, { query, limit = 8 }) {
      const asked = query.trim();
      if (!asked)
        throw new CommandError(
          'invalid-arguments',
          'Give a question or claim in query.'
        );
      const found = await host.recall(asked, limit);
      return found.length
        ? {
            passages: found.map(
              ({ key, title, authors, year, basis, page, text }) => ({
                key,
                title,
                authors,
                year,
                from: basis === 'text' ? 'full text' : 'abstract',
                ...(page === null ? {} : { page }),
                text,
              })
            ),
          }
        : 'No passage in the author’s indexed papers bears on this. They may not be indexed (References → Ask your papers).';
    },
  }),
  command({
    name: 'verify_doi',
    title: 'Look a DOI up',
    description:
      'Look a DOI up at doi.org: the BibTeX entry its registration agency gives, or that there is none. Adds nothing.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: { doi: DOI },
      required: ['doi'],
      additionalProperties: false,
    },
    async run(host, { doi }) {
      const r = await host.lookup(doi);
      if (!r.ok) throw new CommandError('not-found', r.message);
      if (r.from !== 'doi')
        throw new CommandError('refused', 'That is not a DOI.');
      return { key: r.key, bibtex: r.text };
    },
  }),
  command({
    name: 'add_reference',
    title: 'Add a reference',
    description:
      'Look a DOI up at doi.org and add it to the author’s references library, unless it is there already. Returns the key to cite it with.',
    on: 'document',
    access: 'edit',
    input: {
      type: 'object',
      properties: { doi: DOI },
      required: ['doi'],
      additionalProperties: false,
    },
    async run(host, { doi }) {
      openDocument(host);
      const r = await host.lookup(doi);
      if (!r.ok) throw new CommandError('not-found', r.message);
      if (r.from !== 'doi')
        throw new CommandError('refused', 'That is not a DOI.');
      const { key, file, added } = await host.addEntry(r.key, r.text);
      return {
        key,
        file: `${file}.bib`,
        ...(added ? {} : { already_there: true }),
      };
    },
  }),
];

/**
 * The plugin's own tools. Their schemas are the plugin's, so the two can't
 * drift apart, and the plugin checks each call against its own scopes too.
 */
export const ZOTERO_COMMANDS: Command[] = PLUGIN_TOOLS.map((t) => ({
  name: t.name,
  title: t.title,
  description: `Zotero: ${t.description}`,
  on: 'library',
  access: t.annotations.readOnlyHint
    ? 'read'
    : // Waits for the author, like a proposed edit.
      t.scope === 'suggest'
      ? 'propose'
      : 'edit',
  input: t.inputSchema,
  async run(host, args) {
    const r = await host.zotero(t.name, args);
    if (!r.ok) throw new CommandError('failed', r.message);
    return r.result;
  },
}));
