/**
 * The article's plan in the browser (ADR 0084): settled through the
 * comments, its headings put in the text as tracked changes, and asked for
 * in the assistant's chat.
 */
import { PlanController, planRequest } from './plan-controller.ts';
import { aiUse } from '../ai-use/ai-use-service.ts';
import { assistant, speakingAs } from '../assistant/assistant-service.ts';
import { threadWork } from '../assistant/threads/thread-work-service.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits } from '../store/editor-bridge.ts';
import { uiStore } from '../store/ui-store.ts';

export const plan = new PlanController({
  comments,
  work: threadWork,
  insert: (at, text) =>
    !uiStore.getState().readOnly &&
    // The comment doesn't say which model suggested it.
    aiUse.record({ by: null, via: 'edit' }, () =>
      changes.suggest({
        start: at,
        end: at,
        text,
        author: 'assistant',
        role: 'plan',
        note: 'Approved in the plan',
      })
    ),
  edit: (edits) => !uiStore.getState().readOnly && requestEdits(edits),
  pending: () => changes.store.getState().changes,
});

/** Ask the chat for a plan; why it can't be asked, or null. */
export function suggestPlan(goal: string): string | null {
  const problem = assistant.commentProblem();
  if (problem) return problem;
  if (assistant.store.getState().streaming)
    return 'The assistant is still answering in the chat: wait for it, or stop it there.';
  assistant.attach(null);
  void speakingAs('plan', () =>
    assistant.send(planRequest(goal), documentStore.getState().source)
  );
  return null;
}
