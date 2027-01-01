/**
 * Discussions of the assistant's tracked changes (ADR 0092). Each is a
 * comment thread that names its change, so replies, storage and backups are
 * the comments' own (ADR 0083). It is open while the change waits, and
 * closes, and is kept, when that is accepted or rejected. Pure: the two
 * controllers are passed in.
 */
import type { CommentsController } from '../comments/comments-controller.ts';
import type { Thread } from '../comments/threads.ts';
import type { ChangesController } from './changes-controller.ts';
import { describeGroup, groupChanges } from './changes.ts';

export interface ChangeTalksDeps {
  comments: CommentsController;
  changes: ChangesController;
  /** The change a thread is about was settled: stop working on it. */
  settled: (threadId: string) => void;
}

export class ChangeTalks {
  private deps: ChangeTalksDeps;
  /** The document last looked at, and the changes waiting in it then. */
  private seen: { documentId: string; groups: Set<string> } | null = null;

  constructor(deps: ChangeTalksDeps) {
    this.deps = deps;
    const sync = () => this.sync();
    deps.changes.store.addEventListener('change', sync);
    // Either may be read from storage first.
    deps.comments.store.addEventListener('change', sync);
  }

  /** The discussion of a change, if there is one. */
  of(group: string): Thread | null {
    const { threads } = this.deps.comments.store.getState();
    return threads.find((t) => t.change === group) ?? null;
  }

  /**
   * Its discussion, to reply in: started, or opened again. Null when the
   * change isn't there any more.
   */
  async start(group: string): Promise<string | null> {
    const { comments, changes } = this.deps;
    const { source, changes: all } = changes.store.getState();
    const g = groupChanges(all).find((x) => x.id === group);
    const passage = changes.passage(group);
    if (!g || !passage) return null;
    const thread = this.of(group);
    if (thread) {
      if (thread.status === 'resolved')
        await comments.resolve(thread.id, false, 'you');
      return thread.id;
    }
    const { start, end, now, was } = passage;
    const says = describeGroup(g, source);
    return comments.discuss(
      group,
      { start, end, quote: now || was },
      g.note ? `${says} ${g.note}` : says,
      g.role
    );
  }

  private sync() {
    const { comments, changes } = this.deps;
    const c = comments.store.getState();
    const s = changes.store.getState();
    // Between the two hearing of an edit or of another document: wait.
    const { documentId } = s;
    if (!documentId || documentId !== c.documentId || s.source !== c.source)
      return;
    if (!changes.isLoaded()) return;
    const groups = new Set(s.changes.map((x) => x.group));
    const before =
      this.seen?.documentId === documentId ? this.seen.groups : null;
    this.seen = { documentId, groups };
    const turned = new Map<string, Thread>();
    const closed: string[] = [];
    for (const t of c.threads) {
      if (!t.change) continue;
      if (!groups.has(t.change)) {
        if (t.status === 'resolved') continue;
        turned.set(t.id, { ...t, status: 'resolved' });
        closed.push(t.id);
        continue;
      }
      // Brought back by undo.
      const back = before && !before.has(t.change) && t.status === 'resolved';
      // New words replaced all of the old: the anchor went with those.
      const { start, end, now } = changes.passage(t.change)!;
      const moved = t.anchor.start !== start || t.anchor.end !== end;
      if (back || moved)
        turned.set(t.id, {
          ...t,
          ...(back ? { status: 'open' } : {}),
          anchor: { start, end, quote: now || t.anchor.quote },
        });
    }
    if (!turned.size) return;
    void comments.revise((t) => turned.get(t.id) ?? t);
    for (const id of closed) this.deps.settled(id);
  }
}
