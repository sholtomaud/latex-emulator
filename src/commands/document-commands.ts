/** Reading, checking and editing the open document (ADR 0053). Pure. */
import { buildProject } from '../workspace/project.ts';
import type { CiteCheck } from '../references/cite-check.ts';
import { checkResult } from './check.ts';
import { CommandError, command, documentCommand } from './command.ts';
import type { Command, Infer } from './command.ts';
import { placeEdit } from './edit-target.ts';
import type { EditTarget } from './edit-target.ts';
import type { DocumentHost, PreparedEdit } from './host.ts';
import { buildOutline, nodeDetail, revOf } from './outline.ts';
import type { OutlineNode } from './outline.ts';

const NONE = {
  type: 'object',
  properties: {},
  additionalProperties: false,
} as const;

/** The open document, or why there is none. */
export function openDocument(host: DocumentHost) {
  const doc = host.document();
  if (!doc) throw new CommandError('unavailable', 'No document is open.');
  return doc;
}

export const numbered = (source: string, from = 1, to = Infinity) =>
  source
    .split('\n')
    .map((line, i) => `${i + 1}| ${line}`)
    .slice(from - 1, to)
    .join('\n');

/** An outline without offsets, which mean nothing to a reader of ids. */
const outlined = (n: OutlineNode): Record<string, unknown> => ({
  id: n.id,
  kind: n.kind,
  ...(n.number ? { number: n.number } : {}),
  ...(n.title ? { title: n.title } : {}),
  ...(n.environment ? { environment: n.environment } : {}),
  lines: n.lines,
  ...(n.children ? { children: n.children.map(outlined) } : {}),
});

/** Why a key can't be cited, and what is close to it. */
function citationProblem(c: CiteCheck, app: boolean): string {
  if (c.known)
    return `${c.key} is in the references library already, as ${c.known}: cite that.`;
  const why = !app
    ? 'is not in the bibliography.'
    : c.state === 'missing'
      ? 'is not in the references library or Zotero.'
      : 'is not in the references library, and Zotero couldn’t be searched.';
  const close = c.candidates
    .map((x) => `${x.key} (${x.authors} ${x.year}, “${x.title}”)`)
    .join('; ');
  return `${c.key} ${why}${close ? ` Closest: ${close}.` : ''}`;
}

/** Throws when `text` newly cites a work that doesn't exist (ADR 0034). */
export async function refuseInvented(
  host: DocumentHost,
  replaced: string,
  text: string
): Promise<void> {
  const { citations } = host;
  // Keys already in the replaced text are the author's own.
  const before = new Set(citations.keysIn(replaced));
  const checks = await Promise.all(
    citations
      .keysIn(text)
      .filter((key) => !before.has(key))
      .map((key) => citations.check(key))
  );
  const bad = checks.filter(
    (c) => c.state !== 'library' && c.state !== 'zotero'
  );
  if (bad.length)
    throw new CommandError(
      'refused',
      `No edit proposed. ${bad.map((c) => citationProblem(c, !host.citationHelp)).join(' ')} ${host.citationHelp ?? 'Cite only references that exist: find one with references_search or search_items, or leave the citation out and tell the author what needs a source.'}`
    );
}

/**
 * An edit ready to make, or why not: every work it newly cites must exist
 * (ADR 0034), and its target must be there as the caller read it.
 */
export async function prepareEdit(
  host: DocumentHost,
  target: EditTarget,
  replacement: string,
  intent: string
): Promise<PreparedEdit> {
  const { source } = openDocument(host);
  const wanted = placeEdit(source, target, replacement);
  await refuseInvented(
    host,
    source.slice(wanted.start, wanted.end),
    replacement
  );
  // Placed again: the author may have typed during the lookup.
  const now = openDocument(host).source;
  const at = now === source ? wanted : placeEdit(now, target, replacement);
  return { ...at, quote: now.slice(at.start, at.end), intent };
}

const EDIT = {
  type: 'object',
  properties: {
    quote: {
      type: 'string',
      minLength: 1,
      maxLength: 20000,
      description:
        'The text to change, exactly as in the document. Quote the least that says what changes. Give this or id.',
    },
    line: {
      type: 'integer',
      minimum: 1,
      description:
        'The line the quote starts on, needed when it occurs more than once.',
    },
    id: {
      type: 'string',
      minLength: 1,
      maxLength: 500,
      description:
        'A part of the document by its id from get_outline or get_node, e.g. label:sec:methods.',
    },
    rev: {
      type: 'string',
      maxLength: 40,
      description:
        'The part’s rev from get_node, needed to replace it by id: the edit is refused if it has changed since.',
    },
    place: {
      type: 'string',
      enum: ['replace', 'before', 'after'],
      description:
        'Replace it (the default), or put the text before or after it.',
    },
    replacement: {
      type: 'string',
      maxLength: 50000,
      description: 'The LaTeX to put there. Empty deletes what it replaces.',
    },
    intent: {
      type: 'string',
      minLength: 1,
      maxLength: 500,
      description: 'Why, in a sentence. The author sees it with the change.',
    },
  },
  required: ['replacement', 'intent'],
  additionalProperties: false,
} as const;

/** Make an edit one way or the other, then say what it did. */
async function makeEdit(
  host: DocumentHost,
  args: Infer<typeof EDIT>,
  make: (e: PreparedEdit) => Record<string, unknown> | null
) {
  // So that the page is measured as it was before this edit, not another.
  await host.findings(openDocument(host).source);
  const edit = await prepareEdit(host, args, args.replacement, args.intent);
  const before = openDocument(host).source;
  const layoutBefore = host.layout();
  const made = make(edit);
  if (!made)
    throw new CommandError(
      'unavailable',
      'The document can’t be edited now: its editor isn’t open, or this tab is read-only.'
    );
  // Works it cites that only Zotero has join the library.
  await host.citations.ensure(edit.text);
  return { ...made, check: await check(host, { before, layoutBefore }) };
}

async function check(
  host: DocumentHost,
  o: {
    spelling?: boolean;
    before?: string;
    layoutBefore?: ReturnType<DocumentHost['layout']>;
  } = {}
) {
  const { source } = openDocument(host);
  const { diagnostics, complete } = await host.findings(source);
  const trees =
    o.before === undefined
      ? null
      : await Promise.all([host.render(o.before), host.render(source)]);
  return checkResult({
    source,
    diagnostics,
    complete,
    spelling: o.spelling,
    ...(trees?.[0] && trees[1]
      ? {
          rendered: {
            before: trees[0],
            after: trees[1],
            layoutBefore: o.layoutBefore ?? null,
            layoutAfter: host.layout(),
          },
        }
      : {}),
  });
}

/** What any host with a document has. */
export const DOCUMENT_COMMANDS: readonly Command<DocumentHost>[] = [
  documentCommand({
    name: 'get_outline',
    title: 'Outline the document',
    description:
      'The document’s structure: sections, and the paragraphs, equations, figures, tables and lists in them, each with an id to use with get_node and in edits, and its lines.',
    on: 'document',
    access: 'read',
    input: NONE,
    async run(host) {
      const { name, source } = openDocument(host);
      const o = buildOutline(source);
      return {
        name,
        title: o.title,
        class: o.class,
        packages: o.packages,
        rev: revOf(source),
        nodes: o.nodes.map(outlined),
      };
    },
  }),
  documentCommand({
    name: 'get_node',
    title: 'Read a part of the document',
    description:
      'One part of the document by its id: its LaTeX, its rev (for replacing it), what it cites (with authors, year and title), its labels and what it refers to; for a section, its parts.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: { id: { type: 'string', minLength: 1, maxLength: 500 } },
      required: ['id'],
      additionalProperties: false,
    },
    async run(host, { id }) {
      const { source } = openDocument(host);
      const node = nodeDetail(source, buildOutline(source), id);
      if (!node)
        throw new CommandError(
          'not-found',
          `Nothing in the document has the id ${id}: its text may have changed. Read get_outline again.`
        );
      return {
        ...node,
        cites: node.cites.map((key) => {
          const e = host.citations
            .search(key)
            .find((x) => x.key.toLowerCase() === key.toLowerCase());
          return e
            ? { key, authors: e.authors, year: e.year, title: e.title }
            : { key, missing: true };
        }),
      };
    },
  }),
  documentCommand({
    name: 'get_source',
    title: 'Read the source',
    description:
      'The document’s LaTeX, each line numbered ("12| …"), or only some lines of it. Leave the numbers out when you quote.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: {
        from_line: { type: 'integer', minimum: 1 },
        to_line: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
    async run(host, { from_line, to_line }) {
      return numbered(openDocument(host).source, from_line, to_line);
    },
  }),
  documentCommand({
    name: 'check',
    title: 'Check the document',
    description:
      'What is wrong with the document now: errors, warnings and advice with their codes and places, undefined references and citations, and commands the emulator doesn’t support.',
    on: 'document',
    access: 'read',
    input: {
      type: 'object',
      properties: {
        spelling: {
          type: 'boolean',
          description:
            'List the spelling findings too. Without it only their number is given.',
        },
      },
      additionalProperties: false,
    },
    run: (host, { spelling }) => check(host, { spelling }),
  }),
  documentCommand({
    name: 'export_project',
    title: 'Export the project',
    description:
      'The files pdflatex needs, as text: the .tex and its .bib files with the entries it cites. Figures are left out.',
    on: 'document',
    access: 'read',
    input: NONE,
    async run(host) {
      const { name, source } = openDocument(host);
      const p = buildProject({
        name,
        source,
        bibFiles: host.bibFiles(),
        images: [],
      });
      return {
        files: p.files.map((f) => ({
          path: f.path,
          text: new TextDecoder().decode(f.bytes),
        })),
        missing: p.missingBibs.map((b) => `${b}.bib`),
      };
    },
  }),
  documentCommand({
    name: 'propose_edit',
    title: 'Propose an edit',
    description:
      'Suggest a change to the document. It shows as a tracked change with your intent, for the author to accept or reject. Returns the checks on the text with it in place, and what changed on the page.',
    on: 'document',
    access: 'propose',
    input: EDIT,
    run: (host, args, caller) =>
      makeEdit(host, args, (e) => {
        const id = host.suggest(e, caller.name);
        return id ? { status: 'proposed', change_id: id } : null;
      }),
  }),
  documentCommand({
    name: 'apply_edit',
    title: 'Edit the document',
    description:
      'Change the document straight away, without waiting for the author (one undo reverts it). Use propose_edit unless the author asked for the change. Returns the checks on the new text, and what changed on the page.',
    on: 'document',
    access: 'edit',
    input: EDIT,
    run: (host, args, caller) =>
      makeEdit(host, args, (e) =>
        host.edit(e, caller.name) ? { status: 'applied' } : null
      ),
  }),
];

/** What takes the app's store of versions. */
export const VERSION_COMMANDS: readonly Command[] = [
  command({
    name: 'save_version',
    title: 'Save a version',
    description:
      'Save the document as it is as a new version: patch (the default), minor or major.',
    on: 'document',
    access: 'edit',
    input: {
      type: 'object',
      properties: {
        bump: { type: 'string', enum: ['patch', 'minor', 'major'] },
      },
      additionalProperties: false,
    },
    async run(host, { bump = 'patch' }) {
      openDocument(host);
      const saved = await host.saveVersion(bump);
      if (!saved)
        throw new CommandError('unavailable', 'No version could be saved.');
      return saved;
    },
  }),
];
