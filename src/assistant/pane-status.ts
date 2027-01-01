/**
 * What the assistant's pane says about itself (#220): the line by the
 * message box that names the provider and what it gets, the full wording in
 * the settings, and the problems shown over the chat. Pure.
 */

export interface PaneFacts {
  /** The provider's name. */
  provider: string;
  mayRead: boolean;
  suggesting: boolean;
  /** It checks in on progress by itself (ADR 0096). */
  checkingIn: boolean;
  /** The model for suggestions while typing, '' when the server decides. */
  suggestModel: string;
  /** It has the key or address it needs. */
  ready: boolean;
}

/** Always in view while chatting: who answers, and what is sent there. */
export function privacySummary(f: PaneFacts): string {
  if (!f.ready) return `${f.provider} isn’t set up yet`;
  if (!f.mayRead) return `${f.provider} gets your messages, not the document`;
  return `${f.provider} gets this document${f.suggesting ? ', also as you type' : ''}`;
}

export function privacyNote(f: PaneFacts): string {
  if (!f.mayRead) return 'Only your messages are sent, not the document.';
  const model = f.suggestModel && ` (${f.suggestModel})`;
  const typing = f.suggesting
    ? ` As you type, the text around the cursor goes there too${model}.`
    : '';
  const checking = f.checkingIn
    ? ` Now and then, headings, counts and what is waiting (comments too) go there${model} to choose what to do next.`
    : '';
  return `Each message sends this document’s source to ${f.provider}.${typing}${checking}`;
}

/** Whether to offer Assistant setup beside a problem. */
export const pointsToSetup = (problem: string): boolean =>
  problem.includes('Assistant setup');

/** Problems the reader has put away, until they change or come back. */
export class Dismissals {
  private dismissed = '';

  dismiss(problem: string) {
    this.dismissed = problem;
  }

  /** The problem to show now, '' for none. */
  show(problem: string): string {
    if (problem !== this.dismissed) this.dismissed = '';
    return this.dismissed ? '' : problem;
  }
}
