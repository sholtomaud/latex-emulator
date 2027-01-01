/**
 * Approve, Reply and Reject in the browser (ADR 0083): the chat's provider
 * and model, with the document only where the author let the assistant read
 * it, and its edits as tracked changes.
 */
import { ThreadWork } from './thread-work.ts';
import { answerThread } from './thread-run.ts';
import { AssistantTools, THREAD_TOOLS } from '../assistant-tools.ts';
import type { DiscussedChange } from '../assistant-tools.ts';
import { assistant, toolDeps } from '../assistant-service.ts';
import { sharedNotes, told } from '../shared/shared-service.ts';
import { aiUse } from '../../ai-use/ai-use-service.ts';
import { changes } from '../../changes/changes-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { canFinish, roleIn } from '../../comments/threads.ts';
import { uiStore } from '../../store/ui-store.ts';

const discussed = (
  group: string,
  made: (edit: () => boolean) => boolean,
  signal: AbortSignal
): DiscussedChange => ({
  passage: () => changes.passage(group),
  revise(text, reason) {
    if (signal.aborted) return 'Stopped.';
    let problem: string | null = 'The document can’t be edited now.';
    made(() => !(problem = changes.revise(group, text, reason)));
    return problem;
  },
});

export const threadWork = new ThreadWork({
  comments,
  problem: () => assistant.commentProblem(),
  async answer({ ask, thread }, signal) {
    // Allowed when it was asked, perhaps not since: it waited its turn.
    const problem = assistant.commentProblem();
    const document = toolDeps.document();
    if (problem || !document)
      return { text: '', edits: 0, error: problem ?? 'No document is open.' };
    const cfg = assistant.config(assistant.store.getState().settings.provider);
    let edits = 0;
    let finished = false;
    const made = (edit: () => boolean) => {
      if (uiStore.getState().readOnly) return false;
      // Recorded with the model that wrote it (ADR 0040).
      const done = aiUse.record(
        { by: { provider: cfg.provider, model: cfg.model }, via: 'edit' },
        edit
      );
      if (done) edits++;
      return done;
    };
    const change = thread.change ? changes.passage(thread.change) : null;
    if (thread.change && !change)
      return {
        text: '',
        edits: 0,
        error: 'That change has been accepted or rejected.',
      };
    const tools = new AssistantTools(
      {
        ...toolDeps,
        role: () => roleIn(thread),
        remember: async (text, replaces) =>
          signal.aborted
            ? 'Stopped.'
            : sharedNotes.add(
                { text, at: Date.now(), role: roleIn(thread) },
                replaces
              ),
        // Once stopped, or in another document, an edit under way isn't made.
        document: () => (signal.aborted ? null : toolDeps.document()),
        suggest: ({ start, end, text, intent }) =>
          made(() =>
            changes.suggest({
              start,
              end,
              text,
              author: 'assistant',
              role: roleIn(thread),
              note: intent,
            })
          )
            ? changes.store.getState().focus
            : null,
        ...(canFinish(thread) ? { finish: () => (finished = true) } : {}),
        // A tracked change under discussion can be reworded (ADR 0092).
        ...(thread.change
          ? { change: discussed(thread.change, made, signal) }
          : {}),
      },
      THREAD_TOOLS[ask]
    );
    return answerThread({
      cfg,
      ask,
      document,
      thread,
      change,
      told: told(),
      tools,
      edits: () => edits,
      finished: () => finished,
      fetch: (url, init) => fetch(url, init),
      signal,
    });
  },
});
