import { papers } from '../../career/career-service.ts';
import {
  GROUPS,
  STATE_NAMES,
  byUrgency,
  current,
  dueText,
  groupOf,
  newPaper,
  sinceText,
  today,
} from '../../career/submissions.ts';
import type { Group, PaperRecord } from '../../career/submissions.ts';
import { BaseComponent } from '../../core/base-component.ts';
import { uiStore } from '../../store/ui-store.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import '../submission-dialog/submission-dialog.ts';
import type { SubmissionDialogComponent } from '../submission-dialog/submission-dialog.ts';
import template from './submissions-panel.html?raw';
import style from './submissions-panel.css?raw';

/** Every paper, grouped by whose move it is (ADR 0062). */
export class SubmissionsPanelComponent extends BaseComponent {
  static tagName = 'submissions-panel';
  /** The groups the user opened or closed. */
  folded = new Map<Group, boolean>();

  constructor() {
    super(template, style);
  }

  init() {
    this.querySelector('.subs-add')!.addEventListener('click', () =>
      this.dialog().open(newPaper(crypto.randomUUID(), ''))
    );
    const show = () => this.show();
    workspaceStore.addEventListener('change', show);
    papers.store.addEventListener('change', show);
    uiStore.addEventListener('change', show);
    this.show();
  }

  dialog = () =>
    this.querySelector<SubmissionDialogComponent>('submission-dialog')!;

  /** Records are read when the view first shows. */
  show() {
    const { explorerOpen, sideView } = uiStore.getState();
    if (!explorerOpen || sideView !== 'career') return;
    void papers.load();
    const all = byUrgency(papers.list(workspaceStore.getState().documents));
    const now = today(new Date());
    this.querySelector('.subs-groups')!.replaceChildren(
      ...GROUPS.flatMap(([group, name]) => {
        const here = all.filter((p) => groupOf(p) === group);
        return here.length ? [this.group(group, name, here, now)] : [];
      })
    );
  }

  clone<T extends HTMLElement>(selector: string): T {
    const from = this.querySelector<HTMLTemplateElement>(selector)!;
    return from.content.firstElementChild!.cloneNode(true) as T;
  }

  group(group: Group, name: string, here: PaperRecord[], now: string) {
    const el = this.clone<HTMLDetailsElement>('.subs-group-template');
    el.open = this.folded.get(group) ?? group !== 'done';
    el.addEventListener('toggle', () => this.folded.set(group, el.open));
    el.querySelector('summary')!.textContent = `${name} (${here.length})`;
    el.querySelector('ul')!.append(...here.map((p) => this.paper(p, now)));
    return el;
  }

  paper(p: PaperRecord, now: string): HTMLElement {
    const li = this.clone('.subs-paper-template');
    const open = li.querySelector('.subs-open')!;
    open.textContent = p.title;
    open.addEventListener('click', () => this.dialog().open(p));
    const { state, venue, since } = current(p);
    const set = (selector: string, text: string) =>
      (li.querySelector(selector)!.textContent = text);
    // The group says so already.
    if (state !== 'drafting') {
      set('.subs-state', `${STATE_NAMES[state]}: ${venue}`);
      set('.subs-since', sinceText(since, now));
    }
    if (p.due) {
      set('.subs-due', `${p.dueFor || 'Due'} ${dueText(p.due, now)}`);
      li.querySelector('.subs-due')!.toggleAttribute('data-late', p.due < now);
    }
    return li;
  }
}

if (!customElements.get(SubmissionsPanelComponent.tagName)) {
  customElements.define(
    SubmissionsPanelComponent.tagName,
    SubmissionsPanelComponent
  );
}
