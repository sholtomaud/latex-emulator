/** Alerts in the browser: the open document, and the feeds beside the app. */
import { feeds } from '../feeds/feed-service.ts';
import { today } from '../career/submissions.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { Alerts } from './alerts.ts';

export const alerts = new Alerts({
  feed: (file) => feeds.get(file),
  today: () => today(new Date()),
  readPref,
  writePref,
});

const follow = () => {
  const { activeId } = workspaceStore.getState();
  if (activeId) void alerts.follow(activeId);
};
follow();
workspaceStore.addEventListener('change', follow);
