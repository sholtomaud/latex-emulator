/** The document's comment threads (ADR 0025) as commands. Pure. */
import {
  canFinish,
  canResolve,
  isSuggestedSection,
} from '../comments/threads.ts';
import { CommandError, command } from './command.ts';
import type { Caller } from './command.ts';
import { openDocument } from './document-commands.ts';
import type { CommandHost } from './host.ts';

/** An outside agent's words carry its name: threads know only "assistant". */
export const signed = (text: string, { name }: Caller) =>
  name && text.trim() ? `${name}: ${text}` : text;

const voice = (host: CommandHost) => host.role?.() ?? 'assistant';

function threadOf(host: CommandHost, id: string) {
  const thread = host.comments.store
    .getState()
    .threads.find((t) => t.id === id);
  if (!thread) throw new CommandError('not-found', `No comment thread ${id}.`);
  return thread;
}

export const COMMENT_COMMANDS = [
  command({
    name: 'comments_list',
    title: 'List the comments',
    description:
      'The comment threads on the document: each with its id, the quoted text, who opened it (you = the author, assistant = you), open or resolved, and its messages.',
    on: 'document',
    access: 'read',
    input: { type: 'object', properties: {}, additionalProperties: false },
    async run(host) {
      openDocument(host);
      const { comments } = host;
      return {
        threads: comments.store.getState().threads.map((t) => ({
          id: t.id,
          quote: t.anchor.quote,
          openedBy: t.openedBy,
          status: t.status,
          suggestedSection: isSuggestedSection(t) ? t.section.title : undefined,
          textGone: comments.isLost(t) || undefined,
          messages: t.messages.map((m) => ({ author: m.author, text: m.text })),
        })),
      };
    },
  }),
  command({
    name: 'comment_add',
    title: 'Comment on the document',
    description:
      'Open a comment thread on an exact quote from the document. If the quote occurs more than once, give occurrence (1 = first).',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        quote: { type: 'string', minLength: 1, maxLength: 2000 },
        text: { type: 'string', minLength: 1, maxLength: 4000 },
        occurrence: { type: 'integer', minimum: 1 },
      },
      required: ['quote', 'text'],
      additionalProperties: false,
    },
    async run(host, { quote, text, occurrence }, caller) {
      const { source } = openDocument(host);
      const scope = host.scope ? host.scope() : undefined;
      if (scope === null)
        throw new CommandError(
          'stale',
          'The paragraph has changed since the review began: no comment added.'
        );
      const at: number[] = [];
      for (
        let i = source.indexOf(quote);
        i >= 0;
        i = source.indexOf(quote, i + 1)
      )
        if (!scope || (i >= scope.start && i + quote.length <= scope.end))
          at.push(i);
      if (!at.length)
        throw new CommandError(
          'not-found',
          scope
            ? 'That quote is not in the paragraph you are reviewing: quote it exactly from there. No comment added.'
            : 'That quote was not found in the document: quote it exactly.'
        );
      if (at.length > 1 && !occurrence)
        throw new CommandError(
          'refused',
          `That quote occurs ${at.length} times: give occurrence (1 to ${at.length}), or quote more of the sentence.`
        );
      const start = at[(occurrence ?? 1) - 1];
      if (start === undefined)
        throw new CommandError(
          'not-found',
          `There are only ${at.length} occurrences of that quote.`
        );
      const thread = await host.comments.add(
        { start, end: start + quote.length, quote },
        signed(text, caller),
        voice(host)
      );
      if (!thread) throw new CommandError('refused', 'The comment was empty.');
      return { thread_id: thread.id };
    },
  }),
  command({
    name: 'comment_reply',
    title: 'Reply to a comment',
    description:
      'Reply in a comment thread. Give finished when you have nothing more to suggest or ask there: the author is then not asked to approve or reject, and a thread you opened closes. Don’t just say that it is closed.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: {
        thread_id: { type: 'string' },
        text: { type: 'string', minLength: 1, maxLength: 4000 },
        finished: { type: 'boolean' },
      },
      required: ['thread_id', 'text'],
      additionalProperties: false,
    },
    async run(host, { thread_id, text, finished }, caller) {
      openDocument(host);
      const thread = threadOf(host, thread_id);
      const done = !!finished && canFinish(thread);
      await host.comments.reply(
        thread.id,
        voice(host),
        signed(text, caller),
        0,
        done
      );
      return done && thread.openedBy === 'assistant'
        ? 'Replied, and closed.'
        : 'Replied.';
    },
  }),
  command({
    name: 'comment_resolve',
    title: 'Resolve a comment',
    description:
      'Resolve a thread you (the assistant) opened, once the text addresses it. Threads the author opened only the author resolves: reply instead.',
    on: 'document',
    access: 'propose',
    input: {
      type: 'object',
      properties: { thread_id: { type: 'string' } },
      required: ['thread_id'],
      additionalProperties: false,
    },
    async run(host, { thread_id }) {
      openDocument(host);
      const thread = threadOf(host, thread_id);
      if (!canResolve(thread, 'assistant'))
        throw new CommandError(
          'refused',
          'The author opened this thread: only the author resolves it. Reply instead, saying it can be resolved.'
        );
      await host.comments.resolve(thread.id, true, 'assistant');
      return 'Resolved.';
    },
  }),
];
