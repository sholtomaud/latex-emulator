/**
 * Approve, Reply and Reject in the browser (ADR 0083): the chat's provider
 * and model, with the document only where the author let the assistant read
 * it, and its edits as tracked changes.
 */
import { ThreadWork } from './thread-work.ts';
import { answerThread } from './thread-run.ts';
import { AssistantTools, THREAD_TOOLS } from '../assistant-tools.ts';
import { assistant, toolDeps } from '../assistant-service.ts';
import { aiUse } from '../../ai-use/ai-use-service.ts';
import { changes } from '../../changes/changes-service.ts';
import { comments } from '../../comments/comments-service.ts';
import { uiStore } from '../../store/ui-store.ts';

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
    const tools = new AssistantTools(
      {
        ...toolDeps,
        // Once stopped, or in another document, an edit under way isn't made.
        document: () => (signal.aborted ? null : toolDeps.document()),
        suggest({ start, end, text, intent }) {
          if (uiStore.getState().readOnly) return null;
          // Recorded with the model that wrote it (ADR 0040).
          const made = aiUse.record(
            { by: { provider: cfg.provider, model: cfg.model }, via: 'edit' },
            () =>
              changes.suggest({
                start,
                end,
                text,
                author: 'assistant',
                note: intent,
              })
          );
          if (!made) return null;
          edits++;
          return changes.store.getState().focus;
        },
      },
      THREAD_TOOLS[ask]
    );
    return answerThread({
      cfg,
      ask,
      document,
      thread,
      tools,
      edits: () => edits,
      fetch: (url, init) => fetch(url, init),
      signal,
    });
  },
});
