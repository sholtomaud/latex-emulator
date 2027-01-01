/**
 * Edits the assistant proposes (ADR 0034): a word, a phrase or a sentence
 * of the document, and what to put there. Each waits in the chat until the
 * author applies or dismisses it. It follows the author's own edits, and
 * is applied only where its quoted text still stands: never to another
 * copy of the same words. Pure: the editor is passed in.
 */
import { shiftAnchor } from '../comments/anchors.ts';
import type { Edit, Range } from '../comments/anchors.ts';

export type EditStatus =
  | 'pending'
  | 'applied'
  | 'dismissed'
  /** Its text changed before it was applied. */
  | 'gone';

/**
 * Kept with the tool result in the conversation. Changed in place (its
 * position, its status), so every copy of the history sees it.
 */
export interface ProposedEdit extends Range {
  /** The text it replaces. */
  quote: string;
  /** What goes there ('' deletes). */
  text: string;
  reason: string;
  status: EditStatus;
}

/** What the model is told became of its edit. */
export const EDIT_OUTCOME: Record<EditStatus, string> = {
  pending: 'Proposed. The author hasn’t decided yet.',
  applied: 'Proposed, and the author applied it.',
  dismissed: 'Proposed, and the author dismissed it.',
  gone: 'Proposed, but the text changed before it was applied.',
};

/** Where a quote is; with several, the one on `line` (1-based). */
export function locateQuote(
  source: string,
  quote: string,
  line?: number
): Range | { problem: string } {
  const found: { start: number; line: number }[] = [];
  let at = 1;
  let from = 0;
  for (
    let i = source.indexOf(quote);
    quote && i >= 0;
    i = source.indexOf(quote, i + 1)
  ) {
    for (; from < i; from++) if (source[from] === '\n') at++;
    found.push({ start: i, line: at });
  }
  if (!found.length)
    return {
      problem:
        'That quote was not found in the document: quote it exactly, without line numbers.',
    };
  const here =
    found.length === 1 ? found : found.filter((f) => f.line === line);
  if (here.length === 1)
    return { start: here[0].start, end: here[0].start + quote.length };
  if (here.length)
    return {
      problem: `That quote occurs ${here.length} times on line ${line}: quote more of the sentence.`,
    };
  const lines = [...new Set(found.map((f) => f.line))].join(', ');
  return {
    problem: `That quote occurs ${found.length} times, on lines ${lines}: give the line, or quote more of the sentence.`,
  };
}

export interface ChangedPart {
  before: string;
  removed: string;
  added: string;
  after: string;
}

/** The part that differs, in whole words, between what both share. */
export function changedPart(from: string, to: string): ChangedPart {
  const a = from.match(/\s+|\S+/g) ?? [];
  const b = to.match(/\s+|\S+/g) ?? [];
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < shorter - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  return {
    before: a.slice(0, head).join(''),
    removed: a.slice(head, a.length - tail).join(''),
    added: b.slice(head, b.length - tail).join(''),
    after: a.slice(a.length - tail).join(''),
  };
}

/** A question to the chat about an edit it proposed (ADR 0092). */
export function aboutEdit(edit: ProposedEdit, reply: string): string {
  const short = (s: string) =>
    `“${s.length > 200 ? `${s.slice(0, 199)}…` : s}”`.replace(/\s+/g, ' ');
  const what = edit.text
    ? `${short(edit.quote)} to ${short(edit.text)}`
    : `deleting ${short(edit.quote)}`;
  return `About your suggested edit, ${what}:\n\n${reply.trim()}`;
}

export interface EditProposalsDeps {
  /** The document in the editor. */
  source: () => string;
  /**
   * Replace a range in the editor, as one undo step; false when it can't
   * be edited now. The one way an edit reaches the document, so track
   * changes can record it there.
   */
  replace: (
    edit: Range & { text: string; note: string },
    proposed: ProposedEdit
  ) => boolean;
  /** An edit was applied or dismissed, or its text is gone. */
  settled: (edit: ProposedEdit) => void;
}

export class EditProposals {
  private deps: EditProposalsDeps;
  private live = new Set<ProposedEdit>();

  constructor(deps: EditProposalsDeps) {
    this.deps = deps;
  }

  /** The edits waiting for the author, in the order they were proposed. */
  pending(): ProposedEdit[] {
    return [...this.live];
  }

  add(edit: ProposedEdit) {
    this.live.add(edit);
  }

  /** Another conversation is open: follow its pending edits instead. */
  open(edits: ProposedEdit[]) {
    this.live = new Set(edits.filter((e) => e.status === 'pending'));
    this.relocate();
  }

  /** The author's edits, in the old text's offsets, from Monaco. */
  applyEdits(edits: Edit[]) {
    // From the last: each keeps the offsets of those before it.
    for (const e of [...edits].sort((x, y) => y.offset - x.offset))
      for (const p of this.live) {
        const { start, end } = shiftAnchor(p, e);
        Object.assign(p, { start, end });
      }
  }

  /** The text changed as a whole: find each quote again, if it is unique. */
  relocate() {
    const source = this.deps.source();
    for (const p of this.live) {
      if (source.slice(p.start, p.end) === p.quote) continue;
      const at = locateQuote(source, p.quote);
      if ('problem' in at) this.settle(p, 'gone');
      else Object.assign(p, at);
    }
  }

  apply(edit: ProposedEdit): EditStatus {
    if (edit.status !== 'pending') return edit.status;
    const { start, end, quote, text } = edit;
    if (this.deps.source().slice(start, end) !== quote)
      this.settle(edit, 'gone');
    else if (this.deps.replace({ start, end, text, note: edit.reason }, edit))
      this.settle(edit, 'applied');
    return edit.status;
  }

  dismiss(edit: ProposedEdit) {
    if (edit.status === 'pending') this.settle(edit, 'dismissed');
  }

  private settle(edit: ProposedEdit, status: EditStatus) {
    edit.status = status;
    this.live.delete(edit);
    this.deps.settled(edit);
  }
}
