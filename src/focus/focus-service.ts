/**
 * What to focus on in the open document (ADR 0095), kept in step with its
 * comments, tracked changes, errors and sections.
 */
import { threadWork } from '../assistant/threads/thread-work-service.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import { Store } from '../core/store.ts';
import { documentStats } from '../stats/document-stats.ts';
import type { DocumentStats } from '../stats/document-stats.ts';
import { diagnosticsFor } from '../store/diagnostics-merge.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { documentStore } from '../store/document-store.ts';
import { languageClient } from '../workers/language-service.ts';
import { focusItems } from './focus.ts';
import type { FocusItem } from './focus.ts';

export interface FocusLook {
  items: FocusItem[];
  /** Its words, its goal and its headings. */
  stats: DocumentStats;
  errors: number;
}

/** The last text counted, which is off this thread where there is a worker. */
let counted: { source: string; stats: DocumentStats } | null = null;

/** Null while any of it is for another text than the document's. */
export function lookNow(): FocusLook | null {
  const { source } = documentStore.getState();
  const state = diagnosticsStore.getState();
  const c = comments.store.getState();
  const t = changes.store.getState();
  const diagnostics = diagnosticsFor(state, source);
  if (
    !diagnostics ||
    counted?.source !== source ||
    c.source !== source ||
    t.source !== source
  )
    return null;
  const { stats } = counted;
  return {
    items: focusItems({
      threads: c.threads,
      changes: t.changes,
      diagnostics,
      sections: state.language?.sections ?? [],
      unwritten: stats.headings.filter((h) => h.empty),
      busy: new Set(Object.keys(threadWork.store.getState().status)),
    }),
    stats,
    errors: diagnostics.filter((d) => d.severity === 'error').length,
  };
}

export const focusStore = new Store<{ items: FocusItem[] }>({ items: [] });

function refresh() {
  clearTimeout(timer);
  const look = lookNow();
  // For older text: what is shown stays until all have caught up.
  if (look) focusStore.setState({ items: look.items });
}

/** How long after typing it is worked out again. */
const PAUSE_MS = 250;
let timer: ReturnType<typeof setTimeout> | undefined;
function refreshSoon() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const { source } = documentStore.getState();
    if (counted?.source !== source) {
      const stats =
        (await languageClient()?.count(source)) ?? documentStats(source);
      // Typed on meanwhile: that brings its own count.
      if (documentStore.getState().source !== source) return;
      counted = { source, stats };
    }
    refresh();
  }, PAUSE_MS);
}
refreshSoon();
for (const store of [diagnosticsStore, comments.store, changes.store])
  store.addEventListener('change', refreshSoon);
// At once: a quick answer must not come before the comment has left the list.
threadWork.store.addEventListener('change', refresh);
