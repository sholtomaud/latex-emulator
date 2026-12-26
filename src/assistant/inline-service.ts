/**
 * AI inline suggestions in the browser (ADR 0036): on for documents where
 * the author switched "Suggest as I type" on, asking the chat's provider.
 */
import { assistant, assistantKeys } from './assistant-service.ts';
import type { AssistantState } from './assistant-controller.ts';
import { streamChat } from './chat-client.ts';
import {
  INLINE_SYSTEM,
  enough,
  inlineMessage,
} from './inline/inline-context.ts';
import { InlineSuggester } from './inline/inline-suggester.ts';
import { buildChatRequest } from './providers.ts';

export const inlineSuggester = new InlineSuggester({
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  async ask(context, signal) {
    const problem = assistant.suggestProblem();
    if (problem) throw new Error(problem);
    const cfg = assistant.suggestConfig();
    const request = buildChatRequest(
      cfg,
      INLINE_SYSTEM,
      [{ role: 'user', content: inlineMessage(context) }],
      [],
      { quick: true }
    );
    let reply = '';
    for await (const piece of streamChat(cfg.provider, request, {
      fetch: (url, init) => fetch(url, init),
      signal,
    })) {
      reply += piece;
      // Leaving the loop cancels the rest of the reply.
      if (enough(reply)) break;
    }
    return reply;
  },
});

/** Follow the switch; a new document, provider or model tries again. */
let following = '';
function follow({ documentId, suggesting, settings }: AssistantState) {
  inlineSuggester.setOn(suggesting);
  const now = JSON.stringify([
    documentId,
    settings.provider,
    settings.models,
    settings.suggestModels,
    settings.localBaseUrl,
  ]);
  if (now !== following) inlineSuggester.reset();
  following = now;
}
follow(assistant.store.getState());
assistant.store.addEventListener('change', ((e: CustomEvent<AssistantState>) =>
  follow(e.detail)) as EventListener);
assistantKeys.addEventListener('change', () => inlineSuggester.reset());
