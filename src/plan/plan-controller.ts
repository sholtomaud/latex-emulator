/**
 * Settling the article's plan (ADR 0084). Approving a suggested section
 * puts its heading in the document, which needs no model; its comment moves
 * onto that heading, for the assistant to write the section from. A comment
 * on a heading that exists is settled as any other (ADR 0083). The editor
 * is passed in, so this is tested in Node; plan-service.ts wires it.
 */
import type { ThreadWork } from '../assistant/threads/thread-work.ts';
import { decided } from '../assistant/threads/thread-work.ts';
import type { CommentsController } from '../comments/comments-controller.ts';
import { awaitsDecision, isSuggestedSection } from '../comments/threads.ts';
import type { Thread } from '../comments/threads.ts';
import type { TextEdit } from '../changes/changes.ts';
import { shiftAnchor } from '../comments/anchors.ts';
import type { Range } from '../comments/anchors.ts';
import { noteEdits } from './notes.ts';
import { outlineEdits, planMarkdown } from './outline-edit.ts';
import type { PlanEdits } from './outline-edit.ts';
import { planRows, sectionPlace, suggestedParent } from './plan.ts';

export interface PlanDeps {
  comments: CommentsController;
  work: ThreadWork;
  /** Put text in the document as a tracked change; false when it can't be. */
  insert(at: number, text: string): boolean;
  /** Make the author's own edits as one undo step; false when it can't be. */
  edit(edits: TextEdit[]): boolean;
  /** Where the tracked changes that wait are. */
  pending(): Range[];
}

const READ_ONLY =
  'The document can’t be edited now: its editor isn’t open, or this tab is read-only.';

/** What the chat is asked for a plan. */
export const planRequest = (goal: string) =>
  `Suggest a plan for this document${goal.trim() ? `. What I want: ${goal.trim()}` : ', from what it says so far.'}

Read it, then suggest each new section with section_suggest, and what to change in a section that exists with comment_add on its heading. Lines that start with “% plan:” under a heading are what I want that section to cover: to change one, or add one, use propose_edit. Leave out what the comments show I have rejected. Then say in a sentence or two what the plan is.`;

export class PlanController {
  private deps: PlanDeps;

  constructor(deps: PlanDeps) {
    this.deps = deps;
  }

  /** What the plan shows that waits for the author, in its order. */
  waiting(): Thread[] {
    const { source, threads } = this.deps.comments.store.getState();
    return planRows(source, threads).flatMap((r) =>
      r.thread
        ? [r.thread]
        : r.comments!.filter((t) => awaitsDecision(t) && !t.section)
    );
  }

  /** False, with the reason on the comment, when it can't be done. */
  async approve(id: string, more: string): Promise<boolean> {
    const { comments, work } = this.deps;
    const now = () => comments.store.getState();
    const t = now().threads.find((x) => x.id === id);
    if (!t) return false;
    if (!isSuggestedSection(t)) return work.approve(id, more);
    const parent = suggestedParent(now().threads, t);
    if (parent) {
      if (await this.approve(parent.id, '')) return this.approve(id, more);
      work.say(id, READ_ONLY);
      return false;
    }
    work.stop(id);
    const { source, threads } = now();
    const { at, text, heading } = sectionPlace(source, threads, t);
    // Those suggested after it for the same place follow it from now on.
    const rows = planRows(source, threads).filter((r) => r.thread);
    const mine = rows.findIndex((r) => r.thread!.id === id);
    const later = new Set(rows.slice(mine + 1).map((r) => r.thread!.id));
    if (!this.deps.insert(at, text)) {
      work.say(id, READ_ONLY);
      return false;
    }
    work.say(id, '');
    const start = at + text.indexOf(heading);
    const anchor = { start, end: start + heading.length, quote: heading };
    const follows = (x: Thread) =>
      isSuggestedSection(x) &&
      (x.section.after === id ||
        (later.has(x.id) &&
          !x.section.after &&
          x.section.level === t.section.level &&
          x.anchor.start === t.anchor.start));
    await comments.revise((x) => {
      if (x.id === id) {
        const { after: _, ...section } = t.section;
        return { ...x, anchor, section: { ...section, added: true } };
      }
      if (!follows(x)) return x;
      const { after: _, ...section } = x.section!;
      return { ...x, anchor, section };
    });
    await comments.reply(id, 'you', decided('Approved', more));
    return true;
  }

  async reject(id: string, why: string): Promise<void> {
    const { comments, work } = this.deps;
    const { threads } = comments.store.getState();
    const t = threads.find((x) => x.id === id);
    if (t && isSuggestedSection(t)) {
      const inside = threads
        .filter(isSuggestedSection)
        .filter((x) => suggestedParent(threads, x)?.id === id);
      for (const x of inside) await this.reject(x.id, '');
      await comments.revise((x) => {
        if (!isSuggestedSection(x) || x.section.after !== id) return x;
        const { after: _, ...section } = x.section;
        const { after } = t.section;
        return {
          ...x,
          anchor: t.anchor,
          section: { ...section, ...(after ? { after } : {}) },
        };
      });
    }
    await work.reject(id, why);
  }

  async approveAll(): Promise<void> {
    for (const { id } of this.waiting()) {
      // Approved already, with one inside it.
      if (!this.waiting().some((t) => t.id === id)) continue;
      if (!(await this.approve(id, ''))) return;
    }
  }

  async rejectAll(): Promise<void> {
    for (let [t] = this.waiting(); t; [t] = this.waiting())
      await this.reject(t.id, '');
  }

  /**
   * Keep the author's note on a section, or take it away when it is empty
   * (ADR 0087). Why it can't be, or null.
   */
  setNote(sectionId: string, text: string): string | null {
    const { source } = this.deps.comments.store.getState();
    const row = planRows(source, []).find((r) => r.id === sectionId);
    if (!row) return 'This section isn’t in the document any more.';
    const edits = noteEdits(source, row.heading!, row.noteLines!, text);
    return !edits.length || this.deps.edit(edits) ? null : READ_ONLY;
  }

  /** The plan as Markdown to edit (ADR 0088). */
  markdown(): string {
    return planMarkdown(this.deps.comments.store.getState().source);
  }

  /** What saving `markdown` would do, or why it can't be saved. */
  check(markdown: string): PlanEdits | { problem: string } {
    const { source } = this.deps.comments.store.getState();
    return outlineEdits(source, markdown, this.deps.pending());
  }

  /**
   * Make the document's headings and notes read as `markdown`, edited from
   * `base`. Comments go with the text that moves. Why it can't, or null.
   */
  async save(base: string, markdown: string): Promise<string | null> {
    if (this.markdown() !== base)
      return 'The document’s headings or notes have changed since you started. Copy what you wrote, cancel, and edit the plan again.';
    const made = this.check(markdown);
    if ('problem' in made) return made.problem;
    if (!made.edits.length) return null;
    const { comments } = this.deps;
    const was = new Map(
      comments.store.getState().threads.map((t) => [t.id, t.anchor])
    );
    if (!this.deps.edit(made.edits)) return READ_ONLY;
    const { source } = comments.store.getState();
    await comments.revise((t) => {
      const a = was.get(t.id);
      const m =
        a &&
        a.end > a.start &&
        made.moved.find((x) => x.from.start <= a.start && a.end <= x.from.end);
      if (!m) return t;
      // Where it was in its section, after what changed in that.
      let at: Range = {
        start: a.start - m.from.start,
        end: a.end - m.from.start,
      };
      for (const e of [...m.edits].sort((x, y) => y.start - x.start))
        at = shiftAnchor(at, {
          offset: e.start,
          removed: e.end - e.start,
          inserted: e.text.length,
        });
      if (at.end <= at.start) return t;
      const range = { start: m.to + at.start, end: m.to + at.end };
      return {
        ...t,
        anchor: { ...range, quote: source.slice(range.start, range.end) },
      };
    });
    return null;
  }

  /** Have the assistant write an approved section. */
  write(id: string, more: string): boolean {
    return this.deps.work.approve(id, more, 'Write it');
  }
}
