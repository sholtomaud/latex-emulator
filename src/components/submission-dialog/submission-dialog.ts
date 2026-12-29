import { papers } from '../../career/career-service.ts';
import {
  STATE_NAMES,
  current,
  dayText,
  isDay,
  nextStates,
  record,
  round,
  sends,
  today,
  undo,
  venueIdeas,
} from '../../career/submissions.ts';
import type { PaperRecord, State } from '../../career/submissions.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { bibStore } from '../../store/bib-store.ts';
import { requestDialog } from '../../store/dialog-requests.ts';
import { documentStore } from '../../store/document-store.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import type { VersionMeta } from '../../workspace/workspace.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import template from './submission-dialog.html?raw';
import style from './submission-dialog.css?raw';

/** One paper: where it went, what was said, and where it goes (ADR 0062). */
export class SubmissionDialogComponent extends BaseComponent {
  static tagName = 'submission-dialog';
  dialog!: HTMLDialogElement;
  paper: PaperRecord | null = null;
  versions: VersionMeta[] = [];

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  value = (selector: string) => this.$<HTMLInputElement>(selector).value;

  init() {
    this.dialog = this.$('dialog');
    this.$('.sub-close').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => (this.paper = null));
    this.$('.sub-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.add();
    });
    this.$('.sub-state').addEventListener('change', () => this.showFields());
    this.$('.sub-undo').addEventListener('click', () =>
      this.change(undo, 'Removed the last entry.')
    );
    const field = (selector: string, set: (p: PaperRecord) => PaperRecord) =>
      this.$(selector).addEventListener('change', () => this.change(set, ''));
    field('.sub-name', (p) => ({
      ...p,
      title: this.value('.sub-name').trim() || p.title,
    }));
    field('.sub-due-for', (p) => ({
      ...p,
      dueFor: this.value('.sub-due-for').trim(),
    }));
    field('.sub-due', (p) => {
      const due = this.value('.sub-due');
      return { ...p, due: isDay(due) ? due : '' };
    });
    field('.sub-next', (p) => ({
      ...p,
      next: this.value('.sub-next')
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean),
    }));
    this.$('.sub-document').addEventListener('click', () => {
      const id = this.paper!.id;
      this.dialog.close();
      void workspaceActions.open(id);
    });
    this.$('.sub-revision').addEventListener('click', async () => {
      const id = this.paper!.id;
      this.dialog.close();
      if (workspaceStore.getState().activeId !== id)
        await workspaceActions.open(id);
      requestDialog('revision');
    });
    this.$('.sub-remove').addEventListener('click', () => {
      const id = this.paper!.id;
      this.dialog.close();
      void papers.remove(id);
    });
  }

  /** The document, when it is in the app. */
  here = () =>
    workspaceStore.getState().documents.some((d) => d.id === this.paper?.id);

  async open(paper: PaperRecord) {
    if (this.dialog.open) return;
    this.paper = paper;
    this.versions = this.here()
      ? await workspaceActions.versionsOf(paper.id)
      : [];
    this.$<HTMLInputElement>('.sub-on').value = today(new Date());
    this.$<HTMLInputElement>('.sub-venue').value =
      current(paper).state === 'rejected' ? (paper.next[0] ?? '') : '';
    this.show();
    this.dialog.showModal();
    if (!paper.title) this.$('.sub-name').focus();
  }

  /** Save a change; an untitled paper from elsewhere waits for its title. */
  change(edit: (p: PaperRecord) => PaperRecord, status: string) {
    if (!this.paper) return;
    this.paper = edit(this.paper);
    if (this.paper.title) void papers.save(this.paper);
    this.show(status);
  }

  async add() {
    const { paper } = this;
    if (!paper) return;
    if (!paper.title) return this.say('', 'Enter the paper’s title first.');
    const state = this.value('.sub-state') as State;
    const version = this.value('.sub-version');
    const done = record(
      paper,
      { state, on: this.value('.sub-on'), version },
      this.value('.sub-venue')
    );
    if (!done.ok) return this.say('', done.message);
    this.$<HTMLInputElement>('.sub-venue').value = '';
    // The label is what the revision pack compares with (ADR 0044).
    const sent = this.versions.find((v) => v.version === version);
    let marked = '';
    if (
      sends(state) &&
      sent &&
      !sent.label &&
      workspaceStore.getState().activeId === paper.id
    ) {
      await workspaceActions.setVersionLabel(sent.id, 'submitted');
      marked = ` v${version} is now marked “submitted”.`;
    }
    this.change(() => done.paper, `Added.${marked}`);
    const [next] = done.paper.next;
    if (state === 'rejected' && next) {
      this.$<HTMLInputElement>('.sub-venue').value = next;
      this.say(`Next on your list: ${next}.`, '');
    }
  }

  say(status: string, problem: string) {
    this.$('.sub-status').textContent = status;
    this.$('.sub-problem').textContent = problem;
  }

  show(status = '') {
    const { paper } = this;
    if (!paper) return;
    const here = this.here();
    this.say(status, '');
    this.$('.sub-title').textContent = paper.title || 'A paper from elsewhere';
    this.$('.sub-name-label').hidden = here;
    this.$<HTMLInputElement>('.sub-name').value = paper.title;
    this.$<HTMLInputElement>('.sub-due').value = paper.due;
    this.$<HTMLInputElement>('.sub-due-for').value = paper.dueFor;
    this.$<HTMLTextAreaElement>('.sub-next').value = paper.next.join('\n');
    this.$('.sub-document').hidden = !here;
    this.$('.sub-remove').hidden = here;

    this.$('.sub-none').hidden = paper.submissions.length > 0;
    this.$('.sub-undo').hidden = !paper.submissions.length;
    this.$('.sub-history').replaceChildren(
      ...paper.submissions.flatMap((s) =>
        s.steps.map((step) => {
          const li = document.createElement('li');
          const what = document.createElement('strong');
          what.textContent = STATE_NAMES[step.state];
          li.append(
            `${dayText(step.on)}: `,
            what,
            step.state === 'submitted' ? ` to ${s.venue}` : ` (${s.venue})`,
            step.version ? `, v${step.version}` : ''
          );
          return li;
        })
      )
    );

    const options = (list: [string, string][]) =>
      list.map(([value, name]) => new Option(name, value));
    const next = nextStates(paper);
    this.$('.sub-form').hidden = !next.length;
    this.$('.sub-state').replaceChildren(
      ...options(next.map((s) => [s, STATE_NAMES[s]]))
    );
    this.$('.sub-version').replaceChildren(
      ...options([
        ...this.versions.map((v): [string, string] => [
          v.version,
          `v${v.version}${v.label ? ` (${v.label})` : ''}`,
        ]),
        ['', 'Not recorded'],
      ])
    );
    this.showFields();
    this.showIdeas(paper);
    void this.showPoints(paper);
  }

  /** Only what the chosen event needs. */
  showFields() {
    const state = this.value('.sub-state') as State;
    this.$('.sub-venue-label').hidden = state !== 'submitted';
    this.$('.sub-version-label').hidden =
      !sends(state) || !this.versions.length;
  }

  showIdeas(paper: PaperRecord) {
    // The text at hand is the open document's.
    const open = workspaceStore.getState().activeId === paper.id;
    const ideas = venueIdeas(
      paper,
      open ? documentStore.getState().source : '',
      bibStore.getState().sources
    );
    this.$('#sub-venues').replaceChildren(
      ...ideas.map((i) => new Option(i.venue))
    );
    const cited = ideas
      .filter((i) => !paper.next.includes(i.venue))
      .slice(0, 6);
    this.$('.sub-ideas').hidden = !cited.length;
    this.$('.sub-ideas-list').replaceChildren(
      ...cited.map((idea) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `${idea.venue} (${idea.cited})`;
        b.addEventListener('click', () =>
          this.change((p) => ({ ...p, next: [...p.next, idea.venue] }), '')
        );
        return b;
      })
    );
  }

  /** How the answer to the reviewers stands. */
  async showPoints(paper: PaperRecord) {
    const section = this.$('.sub-points');
    const asked = round(paper);
    section.hidden = !asked || !this.here();
    if (section.hidden) return;
    const { revision } = await import('../../revision/revision-service.ts');
    const { points, left } = await revision.count(paper.id);
    this.$('.sub-points-said').textContent = !points
      ? 'Paste the decision letter there to answer it point by point.'
      : left
        ? `${left} of ${points} still to answer.`
        : `All ${points} answered.`;
  }
}

if (!customElements.get(SubmissionDialogComponent.tagName)) {
  customElements.define(
    SubmissionDialogComponent.tagName,
    SubmissionDialogComponent
  );
}
