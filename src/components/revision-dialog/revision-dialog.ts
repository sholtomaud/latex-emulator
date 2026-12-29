import { BaseComponent } from '../../core/base-component.ts';
import type { Passage } from '../../revision/passages.ts';
import type { Point } from '../../revision/revision.ts';
import { onDialogRequest } from '../../store/dialog-requests.ts';
import template from './revision-dialog.html?raw';
import style from './revision-dialog.css?raw';

type Service = typeof import('../../revision/revision-service.ts');

const VERBS = {
  added: 'Added',
  deleted: 'Deleted',
  changed: 'Changed to',
} as const;

const short = (s: string) => (s.length > 200 ? `${s.slice(0, 199)}…` : s);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The revision pack (ADR 0044): a PDF marking what changed between two
 * versions, and the letter answering the reviewers point by point.
 */
export class RevisionDialogComponent extends BaseComponent {
  static tagName = 'revision-dialog';
  dialog!: HTMLDialogElement;
  service: Service | null = null;

  constructor() {
    super(template, style);
  }

  $<T extends HTMLElement>(selector: string): T {
    return this.querySelector<T>(selector)!;
  }

  init() {
    this.dialog = this.$('dialog');
    onDialogRequest('revision', () => void this.open());
    this.$('.revision-close').addEventListener('click', () =>
      this.dialog.close()
    );
    this.dialog.addEventListener('close', () => this.service?.revision.stop());
  }

  /** The first opening loads the service, and listens to it. */
  async load(): Promise<Service> {
    if (this.service) return this.service;
    const s = await import('../../revision/revision-service.ts');
    if (this.service) return this.service;
    this.service = s;
    const { revision } = s;
    const from = this.$<HTMLSelectElement>('.revision-from');
    const to = this.$<HTMLSelectElement>('.revision-to');
    const choose = () => void revision.choose(from.value, to.value);
    from.addEventListener('change', choose);
    to.addEventListener('change', choose);
    // The PDF is printed from the page behind: close the dialog first.
    const leave = (act: () => void) => () => {
      this.dialog.close();
      act();
    };
    this.$('.revision-print').addEventListener('click', leave(s.printMarkedUp));
    this.$('.letter-pdf').addEventListener('click', leave(s.printLetter));
    this.$('.letter-tex').addEventListener('click', s.downloadLetter);
    const report = this.$<HTMLTextAreaElement>('.revision-report');
    this.$('.revision-add').addEventListener('submit', (e) => {
      e.preventDefault();
      void s.addReport(report.value).then(() => (report.value = ''));
    });
    this.$('.revision-threads').addEventListener(
      'click',
      () => void revision.add(s.reviewerPoints())
    );
    const round = this.$<HTMLSelectElement>('.revision-round');
    round.addEventListener('change', () =>
      revision.showRound(Number(round.value))
    );
    this.$('.revision-next-round').addEventListener('click', () => {
      revision.showRound(revision.store.getState().rounds + 1);
      report.focus();
    });
    revision.store.addEventListener('change', () => this.show());
    return s;
  }

  async open() {
    const s = await this.load();
    if (this.dialog.open || !(await s.openRevision())) return;
    const options = (list: [string, string][]) =>
      list.map(([value, label]) => new Option(label, value));
    const { from, to } = s.choices();
    this.$('.revision-from').replaceChildren(...options(from));
    this.$('.revision-to').replaceChildren(...options(to));
    this.$('.revision-threads').hidden = !s.reviewerPoints().length;
    this.show();
    this.dialog.showModal();
  }

  show() {
    const s = this.service!;
    const { from, to, passages, points, problem } = s.revision.store.getState();
    this.$<HTMLSelectElement>('.revision-from').value = from;
    this.$<HTMLSelectElement>('.revision-to').value = to;
    this.$('.revision-summary').textContent = !from
      ? 'Save a version first (Versions, in the side bar): the PDF marks what changed since it.'
      : passages.length
        ? `${plural(passages.length, 'passage')} changed. Deletions are struck through in red, additions underlined in blue.`
        : 'Nothing on the page changed between these two.';
    this.$<HTMLButtonElement>('.revision-print').disabled = !passages.length;
    const alert = this.$('.revision-problem');
    alert.textContent = problem;
    alert.hidden = !problem;

    const { round, rounds } = s.revision.store.getState();
    this.$('.revision-round').replaceChildren(
      ...Array.from(
        { length: rounds },
        (_, i) =>
          new Option(String(i + 1), String(i + 1), false, i + 1 === round)
      )
    );
    this.$('.revision-rounds').hidden = rounds === 1 && !points.length;
    // An empty round isn't followed by another.
    this.$<HTMLButtonElement>('.revision-next-round').disabled =
      round !== rounds || !points.length;

    const list = this.$('.revision-points');
    const old = new Map(
      [...list.children].map((el) => [(el as HTMLElement).dataset.point, el])
    );
    const items = points.map((p) => {
      const item = (old.get(p.id) as HTMLElement) ?? this.item(p);
      this.fill(item, p, passages);
      return item;
    });
    // Moving an element would drop the focus in it.
    if (
      items.length !== list.children.length ||
      items.some((el, i) => list.children[i] !== el)
    )
      list.replaceChildren(...items);

    this.$('.revision-letter').hidden = !points.length;
    const left = points.filter((p) => !p.reply.trim()).length;
    this.$('.revision-left').textContent = left
      ? `${left} of ${plural(points.length, 'point')} still to answer`
      : 'Every point has a reply';
  }

  clone(selector: string): HTMLElement {
    const from = this.$<HTMLTemplateElement>(selector);
    return from.content.firstElementChild!.cloneNode(true) as HTMLElement;
  }

  item(p: Point): HTMLElement {
    const { revision } = this.service!;
    const item = this.clone('.point-template');
    item.dataset.point = p.id;
    item.querySelector('.point-reviewer')!.textContent = p.reviewer;
    item.querySelector('.point-text')!.textContent = p.text;
    const reply = item.querySelector<HTMLTextAreaElement>('.point-reply')!;
    reply.setAttribute('aria-label', `Reply to “${short(p.text)}”`);
    reply.placeholder = 'Your reply, or notes for a draft of it';
    reply.addEventListener(
      'input',
      () => void revision.reply(p.id, reply.value)
    );
    const who = item.querySelector<HTMLInputElement>('.point-who')!;
    who.setAttribute('aria-label', `Who answers “${short(p.text)}”`);
    who.addEventListener('change', () => void revision.assign(p.id, who.value));
    item
      .querySelector('.point-remove')!
      .addEventListener('click', () => void revision.remove(p.id));
    item.querySelector('.point-draft')!.addEventListener('click', () => {
      if (revision.store.getState().drafting === p.id) revision.stop();
      else void revision.draft(p.id);
    });
    return item;
  }

  fill(item: HTMLElement, p: Point, passages: Passage[]) {
    const { revision } = this.service!;
    const { drafting } = revision.store.getState();
    const reply = item.querySelector<HTMLTextAreaElement>('.point-reply')!;
    if (reply.value !== p.reply) reply.value = p.reply;
    const who = item.querySelector<HTMLInputElement>('.point-who')!;
    if (document.activeElement !== who) who.value = p.who ?? '';
    const draft = item.querySelector<HTMLButtonElement>('.point-draft')!;
    draft.textContent = drafting === p.id ? 'Stop drafting' : 'Draft reply';
    draft.disabled = drafting !== null && drafting !== p.id;

    const linked = new Set(revision.linked(p));
    const lost = Math.max(0, p.changes.length - linked.size);
    item.querySelector('.point-summary')!.textContent = `${
      linked.size
        ? `${plural(linked.size, 'change')} linked`
        : 'Link the changes that answer this'
    }${lost ? ` (${lost} no longer there)` : ''}`;
    const list = item.querySelector<HTMLElement>('.point-list')!;
    const boxes = [...list.querySelectorAll('input')];
    if (this.listed.get(list) === passages) {
      boxes.forEach((box, i) => (box.checked = linked.has(passages[i])));
      return;
    }
    this.listed.set(list, passages);
    list.replaceChildren(
      ...passages.map((change) => {
        const row = this.clone('.change-template');
        const box = row.querySelector('input')!;
        box.checked = linked.has(change);
        box.addEventListener(
          'change',
          () => void revision.link(p.id, change, box.checked)
        );
        row.querySelector('.change-where')!.textContent =
          change.where || 'Before the first section';
        row.querySelector('.change-what')!.textContent =
          `${VERBS[change.kind]}: ${short(change.shown)}`;
        return row;
      })
    );
  }

  /** The passages each list of changes shows. */
  listed = new WeakMap<HTMLElement, Passage[]>();
}

if (!customElements.get(RevisionDialogComponent.tagName)) {
  customElements.define(
    RevisionDialogComponent.tagName,
    RevisionDialogComponent
  );
}
