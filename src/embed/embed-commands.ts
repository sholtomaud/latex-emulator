/**
 * The shared commands (ADR 0053) for a page that embeds the components
 * (#77, ADR 0056): the ones that need only a document, as methods named
 * the way JavaScript names them, and one of its own, addReference, since
 * the host keeps the bibliography. No app, no network. Pure.
 */
import { runCommand } from '../commands/command.ts';
import type {
  Command,
  FailureCode,
  Infer,
  ObjectSchema,
} from '../commands/command.ts';
import { DOCUMENT_COMMANDS } from '../commands/document-commands.ts';
import { CommandError } from '../commands/command.ts';
import type { DocumentHost } from '../commands/host.ts';
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { parse } from '../latex/parser/parser.ts';
import { CiteChecker } from '../references/cite-check.ts';
import { findWork } from '../references/same-work.ts';
import {
  bibitemLabels,
  bibliographyFiles,
  walk,
} from '../render/bibliography.ts';

/** What the element around the commands provides. */
export interface EmbedDeps extends Pick<
  DocumentHost,
  'suggest' | 'edit' | 'findings' | 'render' | 'layout'
> {
  source(): string;
  /** .bib sources by name without ".bib": a new object when they change. */
  bibFiles(): Record<string, string>;
  /** `file`'s new text, which now has the entry `key`. */
  addEntry(key: string, file: string, text: string): void;
}

export interface EmbedHost extends DocumentHost {
  addEntry: EmbedDeps['addEntry'];
}

/** The keys of a \begin{thebibliography} written by hand. */
function handWritten(source: string): Set<string> {
  const labels: Parameters<typeof bibitemLabels>[1] = new Map();
  walk(parse(source).root.children, (n) => {
    if (n.kind === 'environment' && n.name === 'thebibliography')
      bibitemLabels(n, labels);
  });
  return new Set(labels.keys());
}

export function embedHost(deps: EmbedDeps): EmbedHost {
  const library = new CiteChecker({
    sources: deps.bibFiles,
    // There is nowhere else to look.
    search: async () => ({ ok: true, hits: [] }),
    add: async () => {},
  });
  const { suggest, edit, findings, render, layout, addEntry } = deps;
  return {
    document: () => ({ name: 'main', source: deps.source() }),
    citations: {
      search: (query, limit) => library.search(query, limit),
      keysIn: (text) => library.keysIn(text),
      ensure: (text) => library.ensure(text),
      check: async (key) =>
        handWritten(deps.source()).has(key.toLowerCase())
          ? { key, state: 'library', candidates: [] }
          : library.check(key),
    },
    citationHelp:
      'Cite only works in bibFiles: add one with addReference, or leave the citation out.',
    bibFiles: deps.bibFiles,
    addEntry,
    suggest,
    edit,
    findings,
    render,
    layout,
  };
}

const REFERENCE = {
  type: 'object',
  properties: {
    bibtex: {
      type: 'string',
      minLength: 1,
      maxLength: 50000,
      description: 'One BibTeX entry, with its key.',
    },
  },
  required: ['bibtex'],
  additionalProperties: false,
} as const satisfies ObjectSchema;

const addReference: Command<EmbedHost> = {
  name: 'add_reference',
  title: 'Add a reference',
  description:
    'Add a BibTeX entry to the document’s .bib file in bibFiles, so that it can be cited. Fires latex-reference, for the host to save it. Refused when its key is already used.',
  on: 'document',
  access: 'edit',
  input: REFERENCE,
  async run(host, args) {
    const text = (args as Infer<typeof REFERENCE>).bibtex.trim();
    const { entries } = parseBibCached(text);
    if (entries.length !== 1)
      throw new CommandError('refused', 'Give one BibTeX entry, complete.');
    const { key } = entries[0];
    const files = host.bibFiles();
    if ((await host.citations.check(key)).state === 'library')
      throw new CommandError(
        'refused',
        `The bibliography already has ${key}. Use another key.`
      );
    const same = findWork(files, entries[0]);
    if (same)
      throw new CommandError(
        'refused',
        `${same.file}.bib already has this work, as ${same.key}. Cite that.`
      );
    const listed = bibliographyFiles(host.document()?.source ?? '');
    const file = listed.find((f) => f in files) ?? listed[0] ?? 'references';
    const before = files[file]?.trimEnd();
    host.addEntry(key, file, `${before ? `${before}\n\n` : ''}${text}\n`);
    return { key, file: `${file}.bib` };
  },
};

const SHARED = [
  'get_outline',
  'get_node',
  'check',
  'propose_edit',
  'apply_edit',
];

export const EMBED_COMMANDS: readonly Command<EmbedHost>[] = [
  ...DOCUMENT_COMMANDS.filter((c) => SHARED.includes(c.name)),
  addReference,
];

/** get_outline → getOutline. */
export const methodName = (command: string) =>
  command.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());

/** Every command's method. */
export const COMMAND_METHODS = EMBED_COMMANDS.map((c) => methodName(c.name));

/** What a command's method rejects with (LatexCommandError in api.ts). */
export class LatexCommandFailure extends Error {
  code: FailureCode;
  constructor(code: FailureCode, message: string) {
    super(message);
    this.name = 'LatexCommandError';
    this.code = code;
  }
}

/** The page is the caller: it may do whatever it could by setting `value`. */
const CALLER = {
  name: '',
  document: 'edit',
  library: 'none',
  denied: '',
} as const;

export async function runEmbedCommand(
  host: EmbedHost,
  method: string,
  args: unknown = {}
): Promise<unknown> {
  const c = EMBED_COMMANDS.find((x) => methodName(x.name) === method);
  const r = await runCommand(
    EMBED_COMMANDS,
    host,
    CALLER,
    c?.name ?? method,
    args
  );
  if (!r.ok) throw new LatexCommandFailure(r.code, r.message);
  return r.value;
}
