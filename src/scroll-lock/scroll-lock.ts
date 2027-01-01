/**
 * Locking the editor's and the page's scrolling together (ADR 0093):
 * scrolling either brings the other to the same passage, and says which
 * passage that is, for the views of comments. The views and their
 * measuring are passed in, so this is tested in Node;
 * scroll-lock-service.ts wires it to the browser.
 */
import { Store } from '../core/store.ts';
import type { Range } from '../latex/source.ts';
import { convert, readingLine, rising, scrollFor } from './scroll-map.ts';
import type { Extent, Place } from './scroll-map.ts';

export type Side = 'editor' | 'page';

export interface ScrollView {
  top(): number;
  extent(): Extent;
  setTop(y: number): void;
}

export interface ScrollLockDeps {
  /** Places both views show now; null while they show different texts. */
  places(): Place[] | null;
  readPref(key: string): string | null;
  writePref(key: string, value: string): void;
}

export interface ScrollLockState {
  on: boolean;
  /** The source in view, while locked. */
  passage: Range | null;
}

const PREF = 'scroll-lock';
const other = (side: Side): Side => (side === 'editor' ? 'page' : 'editor');

export class ScrollLock {
  readonly store: Store<ScrollLockState>;
  private deps: ScrollLockDeps;
  private views: Partial<Record<Side, ScrollView>> = {};
  private places: Place[] | null = null;
  /** Where each was last put by the lock: its own scrolling, coming back. */
  private put: Partial<Record<Side, number>> = {};
  /** The view the reader scrolled last. */
  private leader: Side = 'editor';

  constructor(deps: ScrollLockDeps) {
    this.deps = deps;
    this.store = new Store<ScrollLockState>({
      on: deps.readPref(PREF) === 'true',
      passage: null,
    });
  }

  attach(side: Side, view: ScrollView) {
    this.views[side] = view;
  }

  toggle() {
    const on = !this.store.getState().on;
    this.deps.writePref(PREF, String(on));
    this.store.setState({ on, passage: null });
    this.leader = 'editor';
    if (on) this.changed();
  }

  /** A view was scrolled, by the reader or by this. */
  scrolled(side: Side) {
    if (!this.store.getState().on) return;
    const at = this.views[side]!.top();
    const put = this.put[side];
    if (put !== undefined && Math.abs(at - put) < 1) return;
    delete this.put[side];
    this.leader = side;
    this.follow();
  }

  /**
   * What the views show has changed size or place. The page comes back to
   * the editor; the editor, where someone may be typing, is never moved.
   */
  changed() {
    this.places = null;
    if (this.store.getState().on && this.leader === 'editor') this.follow();
  }

  private follow() {
    const side = this.leader;
    const from = this.views[side];
    const to = this.views[other(side)];
    if (!from || !to) return;
    const [seen, target] = [from.extent(), to.extent()];
    // A closed view has no height, and nothing in it can be measured.
    if (!seen.viewport || !target.viewport) return;
    if (!this.places) {
      const places = this.deps.places();
      if (!places) return;
      this.places = rising(places);
    }
    const { places } = this;
    const pairs = [
      { from: 0, to: 0 },
      ...places.map((p) => ({ from: p[side], to: p[other(side)] })),
      { from: seen.content, to: target.content },
    ];
    const top = from.top();
    to.setTop(scrollFor(convert(pairs, readingLine(top, seen)), target));
    // As it took it: rounded, or stopped at its end.
    this.put[other(side)] = to.top();
    const offsets = places.map((p) => ({ from: p[side], to: p.offset }));
    const passage = {
      start: Math.round(convert(offsets, top)),
      end: Math.round(convert(offsets, top + seen.viewport)),
    };
    const was = this.store.getState().passage;
    if (was?.start !== passage.start || was.end !== passage.end)
      this.store.setState({ passage });
  }
}
