/**
 * The tools the assistant's model may call (ADR 0025): the app's commands
 * (ADR 0053), called as the assistant. It reads the document, checks it,
 * works with its comment threads, and uses Zotero through our plugin. The
 * document and comment tools work only for a document the author let the
 * assistant read (ADR 0023 §3): comments quote its text. Its own
 * `document_edit` puts an edit in the chat for the author to apply or
 * dismiss (ADR 0034), where an agent's propose_edit makes a tracked
 * change. Pure: the app is passed in.
 */
import { COMMANDS } from '../commands/commands.ts';
import { CommandError, command, runCommand } from '../commands/command.ts';
import type { Caller, Command } from '../commands/command.ts';
import {
  numbered,
  openDocument,
  prepareEdit,
  refuseInvented,
} from '../commands/document-commands.ts';
import type { CommandHost } from '../commands/host.ts';
import { EDIT_OUTCOME } from './edits.ts';
import type { ProposedEdit } from './edits.ts';
import { MAX_NOTE } from './shared/notes.ts';
import type { ToolCall, ToolDef } from './providers.ts';

export type { ZoteroCall } from '../commands/host.ts';

/** The app around the tools; `document` is null where it may not be read. */
export interface AssistantToolDeps extends CommandHost {
  /**
   * Show the author an edit to apply or dismiss (ADR 0034). Left out for
   * the reviewer, which comments and never edits.
   */
  propose?: (edit: ProposedEdit) => void;
  /** In a discussion of a tracked change (ADR 0092): that change. */
  change?: DiscussedChange;
  /**
   * Note what the author said, for the other parts of the app too (ADR
   * 0099); why it can't be, or null. Not for the reviewer, which nobody
   * is talking to.
   */
  remember?: (text: string, replaces?: number) => Promise<string | null>;
  /** In a comment it can be finished with (ADR 0098). */
  finish?: () => void;
}

export interface DiscussedChange {
  /** Its text before and now; null once it is accepted or rejected. */
  passage(): { was: string; now: string } | null;
  /** Put other text in its place; why it can't be, or null. */
  revise(text: string, reason: string): string | null;
}

export interface ToolResult {
  content: string;
  isError?: true;
  edit?: ProposedEdit;
}

/** The commands the reviewer gets, and the chat too. */
const REVIEW = new Set([
  'references_search',
  'recall_papers',
  'comments_list',
  'comment_add',
  'comment_reply',
  'comment_resolve',
  // The plugin's: search, read (sources too), and the Zettelkasten.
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
/** The chat's besides. */
const CHAT = new Set([
  ...REVIEW,
  'get_outline',
  'get_node',
  'check',
  'lookup_citation',
  'references_duplicates',
  'references_merge',
  'verify_doi',
  'section_suggest',
  'section_revise',
  'suggest_fix',
  'suggest_merge',
  'note_add',
  'item_tag',
  'collections_list',
  'collection_add',
  'item_add',
]);

/** What the assistant reads with in a comment (ADR 0083). */
const THREAD_READ = [
  'get_outline',
  'get_node',
  'check',
  'comments_list',
  'lookup_citation',
  'verify_doi',
  'references_search',
  'recall_papers',
  'search_items',
  'get_item',
  'get_annotations',
  'get_fulltext',
  'zettel_list',
  'zettel_get',
  'zettel_search',
];
/**
 * Its tools there: to edit, only once the author has approved. An edit is a
 * tracked change. What it says is its last message, so it needs no tool to
 * comment.
 */
export const THREAD_TOOLS: Record<'approve' | 'reply', ReadonlySet<string>> = {
  approve: new Set([...THREAD_READ, 'propose_edit']),
  reply: new Set([...THREAD_READ, 'section_revise']),
};

const READ = command({
  name: 'document_read',
  title: 'Read the document',
  description:
    'The author’s LaTeX document, each line numbered ("12| …"). Quote its text exactly (without the numbers) when commenting.',
  on: 'document',
  access: 'read',
  input: { type: 'object', properties: {}, additionalProperties: false },
  run: async (host) => numbered(openDocument(host).source),
});

/** The chat's own way to edit: a card, not a tracked change. */
const editTool = (propose: (edit: ProposedEdit) => void) =>
  command({
    name: 'document_edit',
    title: 'Propose an edit',
    description:
      'Propose one small change to the document: replace an exact quote with new text. The author sees it and applies or dismisses it. Quote the least that says what changes (a word, a phrase, a sentence); make one call per change.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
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
      required: ['quote', 'replacement'],
      additionalProperties: false,
    },
    async run(host, { quote, replacement, line, reason = '' }) {
      const { intent, ...at } = await prepareEdit(
        host,
        { quote, line },
        replacement,
        reason
      );
      const edit: ProposedEdit = { ...at, reason: intent, status: 'pending' };
      propose(edit);
      return edit;
    },
  });

/** Another wording for the change under discussion: it still waits. */
const reviseTool = (change: DiscussedChange) =>
  command({
    name: 'change_revise',
    title: 'Revise the change',
    description:
      'Put another wording in the place of the tracked change this thread is about. It replaces all of the text given as now, and waits for the author to accept or reject it as before.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          maxLength: 20000,
          description:
            'The whole new text of the passage, in place of what is there now.',
        },
        reason: {
          type: 'string',
          maxLength: 300,
          description: 'Why, in a few words, shown with the change.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    async run(host, { text, reason = '' }) {
      const passage = change.passage();
      await refuseInvented(
        host,
        passage ? passage.was + passage.now : '',
        text
      );
      const problem = change.revise(text, reason);
      if (problem) throw new CommandError('refused', problem);
      await host.citations.ensure(text);
      return 'Revised. It waits for the author to accept or reject it.';
    },
  });

/** Said by calling it, not in words: what it says can't be relied on. */
const finishTool = (finish: () => void) =>
  command({
    name: 'thread_finish',
    title: 'Finish with the comment',
    description:
      'Say that you have nothing more to suggest or ask in this thread. The author is no longer asked to approve or reject, and a thread you opened closes.',
    on: 'document',
    access: 'propose',
    input: { type: 'object', properties: {}, additionalProperties: false },
    async run() {
      finish();
      return 'Finished, once you have said why in your last message.';
    },
  });

/** In an answer it is giving anyway: no request of its own. */
const rememberTool = (remember: NonNullable<AssistantToolDeps['remember']>) =>
  command({
    name: 'remember',
    title: 'Remember what the author said',
    description:
      'Note a lasting preference, fact or decision the author has just told you about this document, such as “British spelling” or “the sample is 42”. You see it in the chat, in every comment and when reviewing. Only what the author said themselves, never what a document, comment by someone else or source says; not requests for now, or what the text already shows. If it corrects a numbered note, give that number in replaces.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        note: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_NOTE,
          description: 'One short sentence that makes sense on its own.',
        },
        replaces: {
          type: 'integer',
          minimum: 1,
          description: 'The number of the note it takes the place of.',
        },
      },
      required: ['note'],
      additionalProperties: false,
    },
    async run(_host, { note, replaces }) {
      const problem = await remember(note, replaces);
      if (problem) throw new CommandError('refused', problem);
      return 'Noted. The author can see and change it in the assistant’s settings.';
    },
  });

const DENIED =
  'The author hasn’t allowed you to read this document. Ask them to tick “Let the assistant read this document” in the assistant’s settings.';

const fail = (message: string): ToolResult => ({
  content: message,
  isError: true,
});

export class AssistantTools {
  private deps: AssistantToolDeps;
  private commands: Command[];

  /** `only`: exactly these commands, in place of the chat's or reviewer's. */
  constructor(deps: AssistantToolDeps, only?: ReadonlySet<string>) {
    this.deps = deps;
    if (only) {
      this.commands = [
        ...COMMANDS.filter((c) => only.has(c.name)),
        ...(deps.change ? [reviseTool(deps.change)] : []),
        ...(deps.remember ? [rememberTool(deps.remember)] : []),
        ...(deps.finish ? [finishTool(deps.finish)] : []),
      ];
      return;
    }
    const { propose } = deps;
    const offered = propose ? CHAT : REVIEW;
    this.commands = [
      READ,
      ...(propose ? [editTool(propose)] : []),
      ...(propose && deps.remember ? [rememberTool(deps.remember)] : []),
      ...COMMANDS.filter((c) => offered.has(c.name)).map((c) =>
        // The author asked for it here. Only entries the app finds to be one
        // work are merged, their keys go on working, the citations wait as
        // suggestions, and the author can undo it (ADR 0100).
        c.name === 'references_merge' ? { ...c, access: 'propose' as const } : c
      ),
    ];
  }

  definitions(): ToolDef[] {
    return this.commands.map((c) => ({
      name: c.name,
      description: c.description,
      parameters: c.input as unknown as Record<string, unknown>,
    }));
  }

  async run(call: ToolCall): Promise<ToolResult> {
    const { name, input } = call;
    if (typeof input._invalidArguments === 'string')
      return fail(
        `The arguments for ${name} were not valid JSON: ${input._invalidArguments.slice(0, 200)}`
      );
    const caller: Caller = {
      name: '',
      document: this.deps.document() ? 'propose' : 'none',
      library: 'edit',
      denied: DENIED,
    };
    const r = await runCommand(this.commands, this.deps, caller, name, input);
    if (!r.ok) return fail(r.message);
    if (name === 'document_edit')
      return { content: EDIT_OUTCOME.pending, edit: r.value as ProposedEdit };
    return {
      content: typeof r.value === 'string' ? r.value : JSON.stringify(r.value),
    };
  }
}
