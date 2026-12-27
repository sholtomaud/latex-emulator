/**
 * The tools the assistant's model may call (ADR 0025): read the document,
 * work with its comment threads, and use Zotero through our plugin. The
 * document and comment tools work only for a document the author let the
 * assistant read (ADR 0023 §3): comments quote its text. The Zotero tools
 * are the plugin's own definitions, so their schemas can't drift apart.
 * Pure: the document, the comments and the plugin are passed in.
 */
import { TOOLS as PLUGIN_TOOLS } from '../../zotero-plugin/src/tools.ts';
import type { CommentsController } from '../comments/comments-controller.ts';
import { canResolve } from '../comments/threads.ts';
import type { CiteCheck, CiteChecker } from '../references/cite-check.ts';
import { EDIT_OUTCOME, locateQuote } from './edits.ts';
import type { ProposedEdit } from './edits.ts';
import type { ToolCall, ToolDef } from './providers.ts';

export type ZoteroCall = (
  name: string,
  args: Record<string, unknown>
) => Promise<{ ok: true; result: unknown } | { ok: false; message: string }>;

export interface AssistantToolDeps {
  /** The open document, or null when the author hasn't allowed reading it. */
  document: () => { name: string; source: string } | null;
  comments: CommentsController;
  zotero: ZoteroCall;
  /** The references library, and whether what is cited exists (ADR 0034). */
  citations: Pick<CiteChecker, 'search' | 'check' | 'keysIn'>;
  /**
   * Show the author an edit to apply or dismiss (ADR 0034). Left out for
   * the reviewer, which comments and never edits.
   */
  propose?: (edit: ProposedEdit) => void;
  /**
   * For the reviewer (ADR 0025 §3): the paragraph under review, where it
   * is now (null once it has changed). New comments must quote it.
   */
  scope?: () => { start: number; end: number } | null;
}

export interface ToolResult {
  content: string;
  isError?: true;
  edit?: ProposedEdit;
}

/** The plugin tools the assistant gets: search, read (sources too), and the Zettelkasten. */
const ZOTERO_TOOLS = new Set([
  'search_items',
  'get_item',
  'get_annotations',
  'get_fulltext',
  'zettel_list',
  'zettel_get',
  'zettel_search',
  'zettel_create',
  'zettel_update',
  'zettel_link',
  'zettel_unlink',
  'zettel_tag',
]);

const object = (
  properties: Record<string, unknown>,
  required: string[] = []
) => ({ type: 'object', properties, required, additionalProperties: false });

const OWN_TOOLS: ToolDef[] = [
  {
    name: 'document_read',
    description:
      'The author’s LaTeX document, each line numbered ("12| …"). Quote its text exactly (without the numbers) when commenting.',
    parameters: object({}),
  },
  {
    name: 'document_edit',
    description:
      'Propose one small change to the document: replace an exact quote with new text. The author sees it and applies or dismisses it. Quote the least that says what changes (a word, a phrase, a sentence); make one call per change.',
    parameters: object(
      {
        quote: {
          type: 'string',
          minLength: 1,
          maxLength: 4000,
          description: 'The text to replace, exactly as in the document.',
        },
        replacement: {
          type: 'string',
          maxLength: 8000,
          description:
            'What goes in its place. Empty deletes the quote. To insert, quote the words beside the place and repeat them here.',
        },
        line: {
          type: 'integer',
          minimum: 1,
          description:
            'The line the quote starts on, needed when it occurs more than once.',
        },
        reason: {
          type: 'string',
          maxLength: 300,
          description: 'Why, in a few words, for the author.',
        },
      },
      ['quote', 'replacement']
    ),
  },
  {
    name: 'references_search',
    description:
      'Search the author’s references library by author, title words, year or key. Returns the citation keys that can be cited now.',
    parameters: object(
      { query: { type: 'string', minLength: 1, maxLength: 200 } },
      ['query']
    ),
  },
  {
    name: 'comments_list',
    description:
      'The comment threads on the document: each with its id, the quoted text, who opened it (you = the author, assistant = you), open or resolved, and its messages.',
    parameters: object({}),
  },
  {
    name: 'comment_add',
    description:
      'Open a comment thread on an exact quote from the document. If the quote occurs more than once, give occurrence (1 = first).',
    parameters: object(
      {
        quote: { type: 'string', minLength: 1, maxLength: 2000 },
        text: { type: 'string', minLength: 1, maxLength: 4000 },
        occurrence: { type: 'integer', minimum: 1 },
      },
      ['quote', 'text']
    ),
  },
  {
    name: 'comment_reply',
    description: 'Reply in a comment thread.',
    parameters: object(
      {
        thread_id: { type: 'string' },
        text: { type: 'string', minLength: 1, maxLength: 4000 },
      },
      ['thread_id', 'text']
    ),
  },
  {
    name: 'comment_resolve',
    description:
      'Resolve a thread you (the assistant) opened, once the text addresses it. Threads the author opened only the author resolves: reply instead.',
    parameters: object({ thread_id: { type: 'string' } }, ['thread_id']),
  },
];

const PERMISSION =
  'The author hasn’t allowed you to read this document. Ask them to tick “Let the assistant read this document” in the assistant pane.';

const ok = (value: unknown): ToolResult => ({
  content: typeof value === 'string' ? value : JSON.stringify(value),
});
const fail = (message: string): ToolResult => ({
  content: message,
  isError: true,
});

export class AssistantTools {
  private deps: AssistantToolDeps;

  constructor(deps: AssistantToolDeps) {
    this.deps = deps;
  }

  definitions(): ToolDef[] {
    return [
      ...OWN_TOOLS.filter(
        (t) => t.name !== 'document_edit' || this.deps.propose
      ),
      ...PLUGIN_TOOLS.filter((t) => ZOTERO_TOOLS.has(t.name)).map((t) => ({
        name: t.name,
        description: `Zotero: ${t.description}`,
        parameters: t.inputSchema as unknown as Record<string, unknown>,
      })),
    ];
  }

  async run(call: ToolCall): Promise<ToolResult> {
    const input = call.input;
    if (typeof input._invalidArguments === 'string')
      return fail(
        `The arguments for ${call.name} were not valid JSON: ${input._invalidArguments.slice(0, 200)}`
      );
    if (ZOTERO_TOOLS.has(call.name)) {
      const r = await this.deps.zotero(call.name, input);
      return r.ok ? ok(r.result) : fail(r.message);
    }
    const own = this.definitions().find((t) => t.name === call.name);
    if (!own) return fail(`Unknown tool ${call.name}.`);
    const doc = this.deps.document();
    if (!doc) return fail(PERMISSION);
    const comments = this.deps.comments;
    const str = (k: string) =>
      typeof input[k] === 'string' ? (input[k] as string) : '';
    switch (call.name) {
      case 'document_read':
        return ok(
          doc.source
            .split('\n')
            .map((line, i) => `${i + 1}| ${line}`)
            .join('\n')
        );
      case 'document_edit':
        return this.edit(input);
      case 'references_search': {
        const references = this.deps.citations.search(str('query'));
        return references.length
          ? ok({
              references: references.map(({ key, authors, year, title }) => ({
                key,
                authors,
                year,
                title,
              })),
            })
          : ok(
              'Nothing in the references library matches. Try search_items to look in Zotero.'
            );
      }
      case 'comments_list':
        return ok({
          threads: comments.store.getState().threads.map((t) => ({
            id: t.id,
            quote: t.anchor.quote,
            openedBy: t.openedBy,
            status: t.status,
            textGone: comments.isLost(t) || undefined,
            messages: t.messages.map((m) => ({
              author: m.author,
              text: m.text,
            })),
          })),
        });
      case 'comment_add': {
        const quote = str('quote');
        const scope = this.deps.scope ? this.deps.scope() : undefined;
        if (scope === null)
          return fail(
            'The paragraph has changed since the review began: no comment added.'
          );
        const at: number[] = [];
        for (
          let i = doc.source.indexOf(quote);
          quote && i >= 0;
          i = doc.source.indexOf(quote, i + 1)
        )
          if (!scope || (i >= scope.start && i + quote.length <= scope.end))
            at.push(i);
        if (!at.length)
          return fail(
            scope
              ? 'That quote is not in the paragraph you are reviewing: quote it exactly from there. No comment added.'
              : 'That quote was not found in the document: quote it exactly.'
          );
        const which =
          typeof input.occurrence === 'number' ? input.occurrence : 0;
        if (at.length > 1 && !which)
          return fail(
            `That quote occurs ${at.length} times: give occurrence (1 to ${at.length}), or quote more of the sentence.`
          );
        const start = at[Math.max(0, (which || 1) - 1)];
        if (start === undefined)
          return fail(`There are only ${at.length} occurrences of that quote.`);
        const thread = await comments.add(
          { start, end: start + quote.length, quote },
          str('text'),
          'assistant'
        );
        return thread
          ? ok({ thread_id: thread.id })
          : fail('The comment was empty.');
      }
      case 'comment_reply':
      case 'comment_resolve': {
        const thread = comments.store
          .getState()
          .threads.find((t) => t.id === str('thread_id'));
        if (!thread) return fail(`No comment thread ${str('thread_id')}.`);
        if (call.name === 'comment_reply') {
          await comments.reply(thread.id, 'assistant', str('text'));
          return ok('Replied.');
        }
        if (!canResolve(thread, 'assistant'))
          return fail(
            'The author opened this thread: only the author resolves it. Reply instead, saying it can be resolved.'
          );
        await comments.resolve(thread.id, true, 'assistant');
        return ok('Resolved.');
      }
    }
    return fail(`Unknown tool ${call.name}.`);
  }

  /** document_edit: checked, then put to the author. */
  private async edit(input: Record<string, unknown>): Promise<ToolResult> {
    const { quote, replacement, line, reason } = input;
    if (typeof quote !== 'string' || typeof replacement !== 'string')
      return fail('Give quote and replacement, both text.');
    if (quote === replacement)
      return fail('The replacement is the same as the quote.');
    // Keys already in the quoted text are the author's own.
    const { citations } = this.deps;
    const before = new Set(citations.keysIn(quote));
    const checks = await Promise.all(
      citations
        .keysIn(replacement)
        .filter((key) => !before.has(key))
        .map((key) => citations.check(key))
    );
    const bad = checks.filter(
      (c) => c.state !== 'library' && c.state !== 'zotero'
    );
    if (bad.length)
      return fail(
        `No edit proposed. ${bad.map(citationProblem).join(' ')} Cite only references that exist: find one with references_search or search_items, or leave the citation out and tell the author what needs a source.`
      );
    // Read now: the author may have typed during the lookup.
    const doc = this.deps.document();
    if (!doc) return fail(PERMISSION);
    const at = locateQuote(
      doc.source,
      quote,
      typeof line === 'number' ? line : undefined
    );
    if ('problem' in at) return fail(at.problem);
    const edit: ProposedEdit = {
      ...at,
      quote,
      text: replacement,
      reason: typeof reason === 'string' ? reason : '',
      status: 'pending',
    };
    this.deps.propose!(edit);
    return { content: EDIT_OUTCOME.pending, edit };
  }
}

/** Why a key can't be cited, and what is close to it, for the model. */
function citationProblem(c: CiteCheck): string {
  const why =
    c.state === 'missing'
      ? 'is not in the references library or Zotero.'
      : 'is not in the references library, and Zotero couldn’t be searched.';
  const close = c.candidates
    .map((x) => `${x.key} (${x.authors} ${x.year}, “${x.title}”)`)
    .join('; ');
  return `${c.key} ${why}${close ? ` Closest: ${close}.` : ''}`;
}
