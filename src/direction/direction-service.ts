/** The direction advisor in the browser. */
import { today } from '../career/submissions.ts';
import { feeds } from '../feeds/feed-service.ts';
import { indexKeys } from '../literature/literature-service.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { DirectionAdvisor } from './direction.ts';

export const direction = new DirectionAdvisor({
  fetch: (url, init) => fetch(url, init),
  keys: indexKeys,
  feed: (file) => feeds.get(file),
  journals: () => feeds.journals(),
  today: () => today(new Date()),
});

let shown = workspaceStore.getState().activeId;
workspaceStore.addEventListener('change', () => {
  const { activeId } = workspaceStore.getState();
  if (activeId !== shown) direction.clear();
  shown = activeId;
});
