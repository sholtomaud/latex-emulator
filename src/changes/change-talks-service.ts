/**
 * Discussing the assistant's tracked changes, in the browser (ADR 0092).
 */
import { ChangeTalks } from './change-talks.ts';
import { changes } from './changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { threadWork } from '../assistant/threads/thread-work-service.ts';

export const talks = new ChangeTalks({
  comments,
  changes,
  settled: (id) => threadWork.stop(id),
});

/** Say something about a change; the assistant answers there. */
export async function replyToChange(group: string, text: string) {
  const id = await talks.start(group);
  if (id) threadWork.reply(id, text);
}
