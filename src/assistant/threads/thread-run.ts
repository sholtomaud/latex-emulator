/**
 * The assistant at work in one comment (ADR 0083). Approved, it makes the
 * change it suggested, as tracked changes; replied to, it answers and can
 * only read. Its last message goes into the comment. Pure: the model and
 * the tools are passed in.
 */
import { SYSTEM_PROMPT } from '../context.ts';
import type { ProviderConfig } from '../providers.ts';
import { runToolLoop, withHint } from '../run-tools.ts';
import type { LoopTools } from '../run-tools.ts';
import type { Thread } from '../../comments/threads.ts';
import type { ThreadAnswer, ThreadAsk } from './thread-work.ts';

/** Fixed text, the same for every comment, so prompt caches keep it. */
export const THREAD_SYSTEM = `${SYSTEM_PROMPT}

You are working in one comment thread on the author's document. Your last message is put in that thread as your reply, as plain text: a sentence or two, without Markdown or code blocks. The author sees nothing else you say.

- When the author has approved your suggestion, make the change with propose_edit, following anything they added. Each edit shows in the text as a tracked change they accept or reject. Do what the thread says and no more. To add a section or a paragraph, give the place with get_outline's ids or a quote, and place before or after. Write finished text, not a placeholder. Then say what you changed. If you can't make the change without knowing something only the author knows, change nothing and ask.
- When the author has replied, answer them. You can't change the text then: if they want the change made, say what you would do and that Approve has you do it.
- A thread may be about a section you suggested for the plan. If the author replies that it should be called or hold something else, change it with section_revise. Once approved, its heading is in the document: asked to write it, put its text straight after that heading, starting with a line break.
- A thread may be about a tracked change you made, which waits for the author to accept or reject it. Say why you made it if they ask. If they want it otherwise, or you come to agree that it should be, put the new wording in its place with change_revise, and say what is different now. Only they accept or reject it.
- When nothing is left to approve or answer, because the author has dropped the idea, settled it another way or agrees that the text is right as it is, call thread_finish and say so in your last message. A thread you opened then closes. Don't say that you are closing a thread without calling it, and don't call it when you have answered a question and your suggestion still stands.
- Before you cite anything, find it with references_search, recall_papers or search_items.`;

const where = (source: string, { anchor }: Thread) =>
  anchor.end > anchor.start
    ? `on line ${source.slice(0, anchor.start).split('\n').length}`
    : 'on text that is no longer in the document';

/** The message asking for one thread's answer. */
export function threadMessage(
  ask: ThreadAsk,
  document: { name: string; source: string },
  thread: Thread,
  change?: { was: string; now: string } | null,
  told = ''
): string {
  const messages = thread.messages.map((m) => ({
    author: m.author,
    text: m.text,
  }));
  return `“${document.name}”, the author's document:

<document>
${document.source}
</document>

${told && `${told}\n\n`}The thread is ${where(document.source, thread)}, about this text:

<quote>
${thread.anchor.quote}
</quote>

${
  thread.section && !thread.section.added
    ? `It suggests a new section, thread_id ${thread.id}: ${JSON.stringify({ title: thread.section.title, about: thread.section.about })}\n\n`
    : ''
}${
    change
      ? `It is about a tracked change of yours, not yet accepted or rejected. The passage before it and now:

<before>
${change.was}
</before>

<now>
${change.now}
</now>

`
      : ''
  }Its messages (you = the author, assistant = you, reviewer = a co-author):
${JSON.stringify(messages)}

${
  ask === 'approve'
    ? 'The author has approved your suggestion: make the change now.'
    : 'The author has replied: answer them.'
}`;
}

export interface ThreadRun {
  cfg: ProviderConfig;
  ask: ThreadAsk;
  document: { name: string; source: string };
  thread: Thread;
  /** The tracked change it is about, if it is (ADR 0092). */
  change?: { was: string; now: string } | null;
  /** What the author has told it about the document (ADR 0099). */
  told?: string;
  tools: LoopTools;
  /** Changes made to the text so far in this run. */
  edits: () => number;
  /** It called thread_finish. */
  finished?: () => boolean;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  signal: AbortSignal;
}

export async function answerThread(o: ThreadRun): Promise<ThreadAnswer> {
  const r = await runToolLoop({
    cfg: o.cfg,
    system: THREAD_SYSTEM,
    history: [
      {
        role: 'user',
        content: threadMessage(o.ask, o.document, o.thread, o.change, o.told),
      },
    ],
    tools: o.tools,
    fetch: o.fetch,
    signal: o.signal,
  });
  const edits = o.edits();
  if (r.error) return { text: '', edits, error: withHint(r.error) };
  const last = r.history.at(-1);
  const text = last?.role === 'assistant' ? last.content.trim() : '';
  const done = o.finished?.() ? { done: true } : {};
  if (text) return { text, edits, ...done, error: '' };
  if (done.done)
    return { text: 'Nothing left to do here.', edits, ...done, error: '' };
  return edits
    ? { text: 'Done: see the tracked change.', edits, error: '' }
    : { text: '', edits, error: 'The assistant gave no answer.' };
}
