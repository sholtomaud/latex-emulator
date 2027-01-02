/**
 * Each document's revisions (ADR 0103), enough of them to find what two
 * devices last shared. Only the revisions a merge may need keep their
 * content: the newest here, and the newest each other device has. Pure.
 */
import type { Content, Revision } from './content.ts';

export interface HistoryState {
  revisions: Revision[];
  /** The revision this device's copy is at, by document. */
  heads: Record<string, string>;
  /** The newest revision each other device has said it is at. */
  acked: Record<string, Record<string, string>>;
}

export class History {
  private revisions = new Map<string, Revision>();
  readonly heads: Record<string, string>;
  readonly acked: Record<string, Record<string, string>>;

  constructor(s: HistoryState = { revisions: [], heads: {}, acked: {} }) {
    for (const r of s.revisions) this.revisions.set(r.id, r);
    this.heads = { ...s.heads };
    this.acked = structuredClone(s.acked);
  }

  get(id: string | undefined): Revision | undefined {
    return id === undefined ? undefined : this.revisions.get(id);
  }

  head(doc: string): Revision | undefined {
    return this.get(this.heads[doc]);
  }

  /** Keep a revision; one here already may gain its content. */
  add(r: Revision): void {
    const have = this.revisions.get(r.id);
    if (!have || have.content === undefined) this.revisions.set(r.id, r);
  }

  ofDoc(doc: string): Revision[] {
    return [...this.revisions.values()].filter((r) => r.doc === doc);
  }

  /** A revision and everything before it. */
  ancestry(id: string): Set<string> {
    const seen = new Set<string>();
    const todo = [id];
    while (todo.length) {
      const next = todo.pop()!;
      const r = this.revisions.get(next);
      if (!r || seen.has(next)) continue;
      seen.add(next);
      todo.push(...r.parents);
    }
    return seen;
  }

  /**
   * What two revisions last shared, as far as it is still kept: null when
   * they were never together, or it was deleted then.
   */
  base(a: string, b: string): Content | null {
    const inB = this.ancestry(b);
    const shared = [...this.ancestry(a)]
      .filter((id) => inB.has(id))
      .map((id) => this.revisions.get(id)!)
      .filter((r) => r.content !== undefined);
    const older = new Set(
      shared.flatMap((r) => r.parents.flatMap((p) => [...this.ancestry(p)]))
    );
    const latest = shared
      .filter((r) => !older.has(r.id))
      .sort((x, y) => y.at - x.at || (x.id < y.id ? -1 : 1));
    return latest[0]?.content ?? null;
  }

  /**
   * Forget what no merge can need, nor the one `arriving` now. Returns what is kept for the document.
   */
  trim(doc: string, devices: string[], arriving?: string): Revision[] {
    const head = this.heads[doc];
    if (head === undefined) return this.ofDoc(doc);
    const at = [head, ...devices.map((d) => this.acked[d]?.[doc])];
    const whole = new Set([...at, arriving]);
    // Shared by all: nothing before it is ever a base again.
    const places = at.map((id) =>
      id === undefined ? new Set<string>() : this.ancestry(id)
    );
    const common = [...places[0]].filter((id) =>
      places.every((p) => p.has(id))
    );
    const past = new Set(
      common.flatMap((id) =>
        this.revisions.get(id)!.parents.flatMap((p) => [...this.ancestry(p)])
      )
    );
    for (const r of this.ofDoc(doc)) {
      if (past.has(r.id) && !whole.has(r.id)) this.revisions.delete(r.id);
      else if (!whole.has(r.id) && r.content !== undefined) {
        const { content: _gone, ...rest } = r;
        this.revisions.set(r.id, rest);
      }
    }
    return this.ofDoc(doc);
  }

  forgetDevice(device: string): void {
    delete this.acked[device];
  }
}
